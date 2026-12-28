/**
 * The admin screens' words in English (T-139a2, D-387): moved out of the
 * screens by area, `admin.<folder>.<screen>.<words>`. Part of the English
 * catalog (en.ts spreads it in).
 */

export const EN_ADMIN: Readonly<Record<string, string>> = /*#__PURE__*/ Object.freeze({
  "admin.accessions.accession_form.no_such_accession": "No such accession",
  "admin.accessions.accession_form.accession": "Accession",
  "admin.accessions.accession_form.there_is_no_such_accession":
    "There is no such accession you can see here.",
  "admin.accessions.accession_form.loading": "Loading…",
  "admin.accessions.accession_form.log_the_arrival_as_a":
    "Log the arrival as a whole: a box of donated materials is one accession. You catalog the items inside later.",
  "admin.accessions.accession_form.deed_of_gift_and_files": "Deed of gift and files",
  "admin.accessions.accession_form.thank_you_letter": "Thank-you letter",
  "admin.accessions.accession_form.someone_else_changed_this_accession":
    "Someone else changed this accession since you opened it. Nothing was overwritten, and your changes here are not saved.",
  "admin.accessions.accession_form.reload_the_latest_version": "Reload the latest version",
  "admin.accessions.accession_form.keep_my_changes_on_screen": "Keep my changes on screen",
  "admin.accessions.accession_form.reloading_discards_your_changes_to":
    "Reloading discards your changes. To keep them, copy them first, reload, then make them again.",
  "admin.accessions.accession_form.not_saved_fix_these_problems": "Not saved: fix these problems.",
  "admin.accessions.accession_form.problems": "Problems",
  "admin.accessions.accession_form.donor": "Donor",
  "admin.accessions.accession_form.someone_who_has_given_before": "Someone who has given before",
  "admin.accessions.accession_form.find_the_donor_in_the": "Find the donor in the catalog",
  "admin.accessions.accession_form.donor_s_name_required": "Donor's name (required)",
  "admin.accessions.accession_form.donor_s_agent_record_id": "Donor's agent record ID (required)",
  "admin.accessions.accession_form.the_donor_vendor_or_transferring":
    "The donor, vendor or transferring body's record under Authorities.",
  "admin.accessions.accession_form.when_and_how": "When and how",
  "admin.accessions.accession_form.accession_number_required": "Accession number (required)",
  "admin.accessions.accession_form.number_type": "Number type",
  "admin.accessions.accession_form.the_identifier_type_s_key":
    "The identifier type's key, such as accession_number.",
  "admin.accessions.accession_form.date_received_required": "Date received (required)",
  "admin.accessions.accession_form.how_it_was_acquired": "How it was acquired",
  "admin.accessions.accession_form.materials": "Materials",
  "admin.accessions.accession_form.description_of_the_materials_required":
    "Description of the materials (required)",
  "admin.accessions.accession_form.describe_the_whole_group_as":
    "Describe the whole group as it arrived.",
  "admin.accessions.accession_form.restrictions": "Restrictions",
  "admin.accessions.accession_form.access_restriction": "Access restriction",
  "admin.accessions.accession_form.holds_the_records_back_from":
    "Holds the records back from the public site while it is in force.",
  "admin.accessions.accession_form.closed_until_required": "Closed until (required)",
  "admin.accessions.accession_form.notes_about_restrictions": "Notes about restrictions",
  "admin.accessions.accession_form.what_the_donor_asked_for":
    "What the donor asked for, in their words. Notes hold nothing back.",
  "admin.accessions.accession_form.deed_of_gift": "Deed of gift",
  "admin.accessions.accession_form.authority": "Authority and funding",
  "admin.accessions.accession_form.authorised_by": "Authorised by",
  "admin.accessions.accession_form.authorised_by_help":
    "The person or committee who agreed to take it in.",
  "admin.accessions.accession_form.authorised_on": "Authorised on",
  "admin.accessions.accession_form.funding": "Funding",
  "admin.accessions.accession_form.funding_help":
    "Where the money came from: a fund, a grant, a donor. Leave out amounts.",
  "admin.accessions.accession_form.deed_status": "Deed status",
  "admin.accessions.accession_form.a_missing_or_unsigned_deed":
    "A missing or unsigned deed holds the records back from the public site.",
  "admin.accessions.accession_form.signed_on": "Signed on",
  "admin.accessions.accession_form.records_cataloged_from_it": "Records cataloged from it",
  "admin.accessions.accession_form.the_objects_archival_units_and":
    "The objects, archival units and digital assets cataloged from this accession, by their record IDs.",
  "admin.accessions.accession_form.find_a_record_cataloged_from": "Find a record cataloged from it",
  "admin.accessions.accession_form.add_a_record_by_its": "Add a record by its ID",
  "admin.accessions.accession_form.staff_note": "Staff note",
  "admin.accessions.accession_form.note": "Note",
  "admin.accessions.accession_form.accessions_and_donors_are_staff":
    "Accessions and donors are staff only: none of this is ever public.",
  "admin.accessions.accession_form.save_accession": "Save accession",
  "admin.accessions.accession_form.save_changes": "Save changes",
  "admin.accessions.accession_form.leave_without_saving": "Leave without saving?",
  "admin.accessions.accession_form.you_have_changes_to_this":
    "You have changes to this accession that are not saved.",
  "admin.accessions.accession_form.a_day_written_yyyy_mm_dd":
    "A day written YYYY-MM-DD, such as 2026-11-30.",
  "admin.accessions.accession_form.not_saved_your_role_doesn_t":
    "Not saved: your role doesn't include changing accessions (Donor relations does).",
  "admin.accessions.accession_form.not_saved_this_accession_can_t":
    "Not saved: this accession can't be found any more.",
  "admin.accessions.accession_form.not_saved_something_it_names_was":
    "Not saved: something it names was changed or removed meanwhile. Check the donor and records and try again.",
  "admin.accessions.accession_form.not_saved_problem": "Not saved. {problem}",
  "admin.accessions.accession_form.accessions": "Accessions",
  "admin.accessions.accession_form.the_accession_is_logged": "The accession is logged.",
  "admin.accessions.accession_form.saved": "Saved.",
  "admin.accessions.accession_form.it_couldn_t_be_reloaded_problem":
    "It couldn't be reloaded. {problem}",
  "admin.accessions.accession_form.showing_the_latest_saved_version_your":
    "Showing the latest saved version. Your changes were discarded.",
  "admin.accessions.accession_form.log_an_accession": "Log an accession",
  "admin.accessions.accession_form.accession_number": "Accession {number}",
  "admin.accessions.accession_form.source_agent_version_version":
    "{sourceAgent} · Version {version}",
  "admin.accessions.accession_form.choose_one_or_fill_in_below": "Choose one, or fill in below",
  "admin.accessions.accession_form.choose": "Choose",
  "admin.accessions.accession_form.none": "None",
  "admin.accessions.accession_form.closed_until_a_date": "Closed until a date",
  "admin.accessions.accession_form.staff_and_researchers_only": "Staff and researchers only",
  "admin.accessions.accession_form.nothing_from_this_accession_will_be":
    "Nothing from this accession will be published before then. {DAY_HELP}",
  "admin.accessions.accession_form.if_known_day_help": "If known. {DAY_HELP}",
  "admin.accessions.accession_form.record_n_id": "Record {n} ID",
  "admin.accessions.accession_form.record_n_name": "Record {n} name",
  "admin.accessions.accession_form.remove_record_n": "Remove record {n}",
  "admin.accessions.accession_form.add": "Add",
  "admin.accessions.accession_form.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.accessions.accession_form.stay_on_this_accession": "Stay on this accession",
  "admin.accessions.accession_list.show_more_accessions": "Show more accessions",
  "admin.accessions.accession_list.accessions": "Accessions",
  "admin.accessions.accession_list.log_new_arrivals_here_first":
    "Log new arrivals here first: a box of donated materials is one accession, before you catalog the individual items inside. It keeps the chain of custody from donor to shelf.",
  "admin.accessions.accession_list.print_accession_register": "Print accession register",
  "admin.accessions.accession_list.filter_accessions": "Filter accessions",
  "admin.accessions.accession_list.number_donor_or_materials": "Number, donor or materials",
  "admin.accessions.accession_list.deed_of_gift": "Deed of gift",
  "admin.accessions.accession_list.how_it_was_acquired": "How it was acquired",
  "admin.accessions.accession_list.clear_filters": "Clear filters",
  "admin.accessions.accession_list.show_more_to_look_through":
    " Show more to look through older ones too.",
  "admin.accessions.accession_list.loading": "Loading…",
  "admin.accessions.accession_list.no_accessions_yet": "No accessions yet.",
  "admin.accessions.accession_list.no_accessions_loaded_match_these":
    "No accessions loaded match these filters.",
  "admin.accessions.accession_list.accessions_newest_first": "Accessions, newest first",
  "admin.accessions.accession_list.accession": "Accession",
  "admin.accessions.accession_list.donor_or_source": "Donor or source",
  "admin.accessions.accession_list.received": "Received",
  "admin.accessions.accession_list.materials": "Materials",
  "admin.accessions.accession_list.only_people_with_the_donor_relations":
    "Only people with the Donor relations role can see accessions and donors.",
  "admin.accessions.accession_list.any": "Any",
  "admin.accessions.accession_list.rows_number_of_the_loaded_number":
    "{rows, number} of the {loaded, number} accessions loaded match.",
  "admin.accessions.catalog_picker.search": "Search",
  "admin.accessions.deeds.deeds_of_gift": "Deeds of gift",
  "admin.accessions.deeds.the_legal_record_that_a":
    "The legal record that a donor gave the materials. Attach the signed copy to the accession when it comes back.",
  "admin.accessions.deeds.loading": "Loading…",
  "admin.accessions.deeds.no_accessions_yet": "No accessions yet.",
  "admin.accessions.deeds.deeds_those_still_waiting_first": "Deeds, those still waiting first",
  "admin.accessions.deeds.accession": "Accession",
  "admin.accessions.deeds.donor": "Donor",
  "admin.accessions.deeds.deed_status": "Deed status",
  "admin.accessions.deeds.signed_on": "Signed on",
  "admin.accessions.deeds.mark": "Mark",
  "admin.accessions.deeds.no_such_accession": "No such accession",
  "admin.accessions.deeds.deed_of_gift": "Deed of gift",
  "admin.accessions.deeds.there_is_no_such_accession":
    "There is no such accession you can see here.",
  "admin.accessions.deeds.change_the_deed_status": "Change the deed status",
  "admin.accessions.deeds.until_the_deed_is_signed":
    "Until the deed is signed, the records cataloged from this accession are held back from the public site.",
  "admin.accessions.deeds.history_of_the_deed": "History of the deed",
  "admin.accessions.deeds.loading_the_history": "Loading the history…",
  "admin.accessions.deeds.no_changes_recorded": "No changes recorded.",
  "admin.accessions.deeds.n_accessions_are_missing_a_signed":
    "{count, plural, one {# accession is missing a signed deed.} other {# accessions are missing a signed deed.}} Until one is on file, their items can be cataloged but are held back from the public site.",
  "admin.accessions.deeds.deed_of_gift_for_number": "Deed of gift for {number}",
  "admin.accessions.deeds.signed_on_deed_signed_on": "Signed on {deedSignedOn}",
  "admin.accessions.deeds.the_history_couldn_t_be_loaded":
    "The history couldn't be loaded. {problem}",
  "admin.accessions.deeds.logged_as_to_status": "Logged as {toStatus}",
  "admin.accessions.deeds.signed_on_signed_on": "(signed on {signedOn})",
  "admin.accessions.deeds.what_what2_by_recorded_by_name":
    "{what}{what2}, by {recordedByName}, {recordedAt}",
  "admin.accessions.deed_scans.name": "Name",
  "admin.accessions.deed_scans.size": "Size",
  "admin.accessions.deed_scans.type": "Type",
  "admin.accessions.deed_scans.added": "Added",
  "admin.accessions.deed_scans.virus_scan": "Virus scan",
  "admin.accessions.deed_scans.actions": "Actions",
  "admin.accessions.deed_scans.signed_deed_and_other_papers": "Signed deed and other papers",
  "admin.accessions.deed_scans.the_scanned_deed_extra_pages":
    "The scanned deed, extra pages or letters kept with this accession. A scan is optional. Staff only: these files are never shown on the public sites.",
  "admin.accessions.deed_scans.add_files": "Add files",
  "admin.accessions.deed_scans.cancel_upload": "Cancel upload",
  "admin.accessions.deed_scans.it_is_taken_off_this":
    "It is taken off this accession. The deed status doesn’t change. Its copy on the server is deleted once nothing uses it.",
  "admin.accessions.deed_scans.loading_the_files": "Loading the files…",
  "admin.accessions.deed_scans.no_files_yet": "No files yet.",
  "admin.accessions.deed_scans.these_files_have_not_been":
    "These files have not been scanned for viruses: this server has no virus scanner set up. Open them only if you trust where they came from.",
  "admin.accessions.deed_scans.deed_of_gift": "Deed of gift",
  "admin.accessions.deed_scans.no_accession_names_this_record":
    "No accession names this record, so there is no deed of gift for it here.",
  "admin.accessions.deed_scans.no_deed_status_is_recorded": "No deed status is recorded. ",
  "admin.accessions.deed_scans.open_the_accession_s_deed": "Open the accession’s deed",
  "admin.accessions.deed_scans.staff_only_never_shown_on":
    "Staff only: never shown on the public sites.",
  "admin.accessions.deed_scans.no_scan_of_the_deed": "No scan of the deed is kept.",
  "admin.accessions.deed_scans.quarantined_can_t_be_downloaded": "Quarantined: can't be downloaded",
  "admin.accessions.deed_scans.download_once_a_scan_succeeds": "Download once a scan succeeds",
  "admin.accessions.deed_scans.download_once_the_scan_is_done": "Download once the scan is done",
  "admin.accessions.deed_scans.it_couldn_t_be_uploaded_try": "It couldn't be uploaded. Try again.",
  "admin.accessions.deed_scans.it_is_larger_than_this_server":
    "It is larger than this server takes.",
  "admin.accessions.deed_scans.it_is_larger_than_the_virus":
    "It is larger than the virus scanner accepts.",
  "admin.accessions.deed_scans.your_organization_has_used_all_its":
    "Your organization has used all its space for files.",
  "admin.accessions.deed_scans.the_server_is_running_out_of":
    "The server is running out of disk space. Ask whoever runs Oculus.",
  "admin.accessions.deed_scans.the_file_is_empty": "The file is empty.",
  "admin.accessions.deed_scans.its_name_can_t_be_kept":
    "Its name can't be kept: rename it and try again.",
  "admin.accessions.deed_scans.this_accession_already_has_as_many":
    "This accession already has as many files as it can keep.",
  "admin.accessions.deed_scans.your_role_doesn_t_include_adding":
    "Your role doesn't include adding files to accessions.",
  "admin.accessions.deed_scans.this_server_isn_t_set_up": "This server isn't set up to keep files.",
  "admin.accessions.deed_scans.download_name": "Download {name}",
  "admin.accessions.deed_scans.view_name_opens_in_a_new": "View {name} (opens in a new tab)",
  "admin.accessions.deed_scans.remove_name": "Remove {name}",
  "admin.accessions.deed_scans.file_it_is_larger_than_this":
    "{file}: it is larger than this server takes ({max}).",
  "admin.accessions.deed_scans.file_the_file_is_empty": "{file}: the file is empty.",
  "admin.accessions.deed_scans.uploading_file": "Uploading {file}…",
  "admin.accessions.deed_scans.file_cancelled": "{file}: cancelled.",
  "admin.accessions.deed_scans.added_added": "{added} added.",
  "admin.accessions.deed_scans.not_added_problem": "Not added: {problem}",
  "admin.accessions.deed_scans.removed_file": "Removed {file}.",
  "admin.accessions.deed_scans.your_role_doesn_t_include_removing":
    "Your role doesn't include removing files from accessions.",
  "admin.accessions.deed_scans.file_wasn_t_removed_what": "{file} wasn't removed. {what}",
  "admin.accessions.deed_scans.this_file": "this file",
  "admin.accessions.deed_scans.remove_removing": "Remove {removing}?",
  "admin.accessions.deed_scans.remove_the_file": "Remove the file",
  "admin.accessions.deed_scans.the_files_couldn_t_be_loaded":
    "The files couldn't be loaded. {problem}",
  "admin.accessions.deed_scans.files_on_this_accession": "Files on this accession",
  "admin.accessions.deed_scans.signed_on_signed_on": "Signed on {signedOn}.",
  "admin.accessions.deed_scans.files_kept_with_the_accession": "Files kept with the accession",
  "admin.accessions.donor_links.donor_links": "Donor links",
  "admin.accessions.donor_links.send_one_donor_a_link":
    "Send one donor a link to fill in and sign a deed of gift online, or open it on a tablet for a donor who is here in person. Each link works once and expires.",
  "admin.accessions.donor_links.make_a_link": "Make a link",
  "admin.accessions.donor_links.there_is_no_approved_deed":
    "There is no approved deed of gift form yet. Approve one under Deed templates first.",
  "admin.accessions.donor_links.site": "Site",
  "admin.accessions.donor_links.deed_of_gift_form": "Deed of gift form",
  "admin.accessions.donor_links.days_it_stays_open": "Days it stays open",
  "admin.accessions.donor_links.note_for_staff_optional": "Note for staff (optional)",
  "admin.accessions.donor_links.who_it_is_for_for":
    "Who it is for, for example. Donors never see it.",
  "admin.accessions.donor_links.email_it_to_the_donor": "Email it to the donor (optional)",
  "admin.accessions.donor_links.leave_empty_to_copy_the":
    "Leave empty to copy the link or use it on a tablet.",
  "admin.accessions.donor_links.make_the_link": "Make the link",
  "admin.accessions.donor_links.the_link_was_made_and":
    "The link was made and emailed to the donor.",
  "admin.accessions.donor_links.the_link_was_made_this":
    "The link was made. This is the only time its address is shown: copy it now.",
  "admin.accessions.donor_links.copied": "Copied",
  "admin.accessions.donor_links.copy_the_link": "Copy the link",
  "admin.accessions.donor_links.open_on_this_tablet": "Open on this tablet",
  "admin.accessions.donor_links.this_site_has_no_public":
    "This site has no public address set here yet, so only the path is shown. Ask your administrator to add the site's public address.",
  "admin.accessions.donor_links.tablet_mode_after_the_donor":
    "Tablet mode: after the donor sends the form, the tablet shows a page asking for it back, with nothing of what they wrote.",
  "admin.accessions.donor_links.no_links_yet": "No links yet.",
  "admin.accessions.donor_links.made": "Made",
  "admin.accessions.donor_links.form": "Form",
  "admin.accessions.donor_links.note": "Note",
  "admin.accessions.donor_links.expires": "Expires",
  "admin.accessions.donor_links.state": "State",
  "admin.accessions.donor_links.action": "Action",
  "admin.accessions.donor_links.its_accession": "Open its accession",
  "admin.accessions.donor_links.opened_on": "Opened {day}",
  "admin.accessions.donor_links.withdraw": "Withdraw",
  "admin.accessions.donor_links.signed": "Signed",
  "admin.accessions.donor_links.withdrawn": "Withdrawn",
  "admin.accessions.donor_links.expired": "Expired",
  "admin.accessions.donor_links.open": "Open",
  "admin.accessions.donor_links.email_isn_t_set_up_for":
    "Email isn't set up for Oculus, so the link can't be emailed. Copy it instead and send it yourself.",
  "admin.accessions.donor_links.this_site_has_no_public_address":
    "This site has no public address here yet, so the link can't be emailed. Copy it instead.",
  "admin.accessions.donor_links.the_email_couldn_t_be_handed":
    "The email couldn't be handed to the mail server, so the link was withdrawn. Try again in a moment.",
  "admin.accessions.donor_links.this_link_was_already_signed_or":
    "This link was already signed or withdrawn.",
  "admin.accessions.donor_links.deed_of_gift_form_2": "[deed of gift form]",
  "admin.accessions.donor_links.site_unknown": "[site]",
  "admin.accessions.donor_links.n_links": "{count, plural, one {# link} other {# links}}",
  "admin.accessions.donor_nav.donor_relations": "Donor relations",
  "admin.accessions.donor_nav.accessions": "Accessions",
  "admin.accessions.donor_nav.intake": "Intake",
  "admin.accessions.donor_nav.object_exit": "Object exit",
  "admin.accessions.donor_nav.deeds": "Deeds",
  "admin.accessions.donor_nav.donors": "Donors",
  "admin.accessions.donor_nav.donor_links": "Donor links",
  "admin.accessions.donor_nav.signed_forms": "Signed forms",
  "admin.accessions.donors.donors": "Donors",
  "admin.accessions.donors.the_people_and_organizations_who":
    "The people and organizations who have given materials, with every accession they made.",
  "admin.accessions.donors.giving_setup_and_totals": "Giving setup and totals",
  "admin.accessions.donors.loading": "Loading…",
  "admin.accessions.donors.no_donors_yet_they_appear":
    "No donors yet: they appear here once an accession names them.",
  "admin.accessions.donors.donors_latest_gift_first": "Donors, latest gift first",
  "admin.accessions.donors.donor": "Donor",
  "admin.accessions.donors.accessions": "Accessions",
  "admin.accessions.donors.last_gift": "Last gift",
  "admin.accessions.donors.contact_details": "Contact details",
  "admin.accessions.donors.none_yet": "None yet",
  "admin.accessions.donors.saved": "Saved",
  "admin.accessions.donors.none": "None",
  "admin.accessions.donors.this_organization_has_more_accessions":
    "This organization has more accessions than one list can gather: the oldest donors may be missing here. Find them from their accessions.",
  "admin.accessions.donors.no_contact_details_are_saved":
    "No contact details are saved for this donor yet.",
  "admin.accessions.donors.email": "Email",
  "admin.accessions.donors.phone": "Phone",
  "admin.accessions.donors.address": "Address",
  "admin.accessions.donors.note": "Note",
  "admin.accessions.donors.save_contact_details": "Save contact details",
  "admin.accessions.donors.remove_contact_details": "Remove contact details",
  "admin.accessions.donors.remove_these_contact_details": "Remove these contact details?",
  "admin.accessions.donors.oculus_forgets_them_the_donor":
    "Oculus forgets them. The donor and their accessions stay.",
  "admin.accessions.donors.contact_details_are_visible_to_staff":
    "Contact details are visible to staff with the Donor relations role only.",
  "admin.accessions.donors.someone_else_changed_these_contact_details":
    "Someone else changed these contact details since you opened them. Nothing was overwritten. Reload the page to see theirs.",
  "admin.accessions.donors.not_what_your_role_doesn_t":
    "Not {what}: your role doesn't include changing donors.",
  "admin.accessions.donors.not_what_found": "Not {what}: {found}",
  "admin.accessions.donors.not_what_problem": "Not {what}. {problem}",
  "admin.accessions.donors.the_contact_details_are_saved": "The contact details are saved.",
  "admin.accessions.donors.the_contact_details_are_removed": "The contact details are removed.",
  "admin.accessions.donors.remove_the_contact_details": "Remove the contact details",
  "admin.accessions.donors.thank_you_letter_for_number": "Thank-you letter for {number}",
  "admin.accessions.generate_deed.generate_a_deed": "Generate a deed",
  "admin.accessions.generate_deed.loading_the_deed_templates": "Loading the deed templates…",
  "admin.accessions.generate_deed.there_is_no_approved_deed":
    "There is no approved deed of gift template yet. Approve one under Deed templates first.",
  "admin.accessions.generate_deed.deed_template": "Deed template",
  "admin.accessions.generate_deed.oculus_couldn_t_check_whether":
    "Oculus couldn't check whether this paper form prints every letter. Look over the downloaded form before it is signed.",
  "admin.accessions.generate_deed.download_the_paper_form_pdf": "Download the paper form (PDF)",
  "admin.accessions.generate_deed.preparing_the_paper_form": "Preparing the paper form…",
  "admin.accessions.generate_deed.or_a_link_to_sign": "Or a link to sign online",
  "admin.accessions.generate_deed.site_the_form_opens_on": "Site the form opens on",
  "admin.accessions.generate_deed.days_it_stays_open": "Days it stays open",
  "admin.accessions.generate_deed.email_it_to_the_donor": "Email it to the donor (optional)",
  "admin.accessions.generate_deed.make_a_donor_link": "Make a donor link",
  "admin.accessions.generate_deed.the_link_was_made_and":
    "The link was made and emailed to the donor. Mark the deed as sent below.",
  "admin.accessions.generate_deed.the_link_was_made_this":
    "The link was made. This is the only time its address is shown: copy it now.",
  "admin.accessions.generate_deed.copied": "Copied",
  "admin.accessions.generate_deed.copy_the_link": "Copy the link",
  "admin.accessions.generate_deed.open_on_this_tablet": "Open on this tablet",
  "admin.accessions.generate_deed.this_site_has_no_public":
    "This site has no public address set here yet, so only the path is shown. Ask your administrator to add the site's public address.",
  "admin.accessions.generate_deed.mark_the_deed": "Mark the deed",
  "admin.accessions.generate_deed.mark_as_sent": "Mark as sent",
  "admin.accessions.generate_deed.once_the_donor_has_the":
    "Once the donor has the link or the paper form.",
  "admin.accessions.generate_deed.signed_on": "Signed on",
  "admin.accessions.generate_deed.the_day_the_donor_signed":
    "The day the donor signed. Leave it empty if you don't know.",
  "admin.accessions.generate_deed.mark_as_signed": "Mark as signed",
  "admin.accessions.generate_deed.the_signing_day_can_t": "The signing day can't be after today.",
  "admin.accessions.generate_deed.the_first_20_found": "(the first 20 found)",
  "admin.accessions.generate_deed.this_paper_form_isn_t_faithful":
    "This paper form isn't faithful: its font ({fontName}) can't print {replaced, plural, one {# character} other {# characters}}, which show as “?”: {listed}{more}. Write them in by hand before it is signed, or send a donor link instead.",
  "admin.accessions.generate_deed.this_template_is_no_longer_approved":
    "This template is no longer approved, so its paper form can't be printed. Reload the page and choose another.",
  "admin.accessions.generate_deed.this_template_or_accession_isn_t":
    "This template or accession isn't here any more. Reload the page and try again.",
  "admin.accessions.generate_deed.you_no_longer_have_donor_access":
    "You no longer have donor access, so the paper form can't be downloaded. Ask your administrator.",
  "admin.accessions.generate_deed.the_paper_form_couldn_t_be":
    "The paper form couldn't be downloaded. {problem}",
  "admin.accessions.generate_deed.the_deed_templates_couldn_t_be":
    "The deed templates couldn't be loaded. {problem}",
  "admin.accessions.generate_deed.send_source_agent_a_link_to":
    "Send {sourceAgent} a link to sign online, open it on a tablet here, or print the paper form. The donor's name, the day the materials arrived and what arrived are filled in from this accession; contact details never are.",
  "admin.accessions.generate_deed.leave_empty_to_copy_the_link":
    "Leave empty to copy the link or use it on a tablet. Its note for staff is {number}.",
  "admin.accessions.generate_deed.on_signed_on": "on {signedOn}",
  "admin.accessions.generate_deed.marked_as_signed_what": "Marked as signed{what}.",
  "admin.accessions.generate_deed.marked_as_sent": "Marked as sent.",
  "admin.accessions.gift_letter.gift_letter": "Gift letter",
  "admin.accessions.gift_letter.this_donor_doesn_t_exist":
    "This donor doesn't exist, or you can't see them.",
  "admin.accessions.gift_letter.loading": "Loading…",
  "admin.accessions.gift_letter.no_such_gift": "No such gift",
  "admin.accessions.gift_letter.this_gift_doesn_t_exist":
    "This gift doesn't exist, or you can't see it.",
  "admin.accessions.gift_letter.a_thank_you_letter_and":
    "A thank-you letter and receipt for this gift. Check the receipt's wording against your own tax rules, change any of it, then print it or save it as a PDF from the print window. Oculus doesn't keep the letter.",
  "admin.accessions.gift_letter.the_amount_isn_t_shown":
    "The amount isn't shown to you (it needs the Finances permission), so the letter leaves it out. Type it in below if it belongs there.",
  "admin.accessions.gift_letter.date": "Date",
  "admin.accessions.gift_letter.name_and_address": "Name and address",
  "admin.accessions.gift_letter.greeting": "Greeting",
  "admin.accessions.gift_letter.letter": "Letter",
  "admin.accessions.gift_letter.leave_an_empty_line_between":
    "Leave an empty line between paragraphs.",
  "admin.accessions.gift_letter.closing": "Closing",
  "admin.accessions.gift_letter.signed_by": "Signed by",
  "admin.accessions.gift_letter.their_title": "Their title",
  "admin.accessions.gift_letter.print_the_letter": "Print the letter",
  "admin.accessions.gift_letter.start_again": "Start again",
  "admin.accessions.gift_letter.the_letter_as_it_prints": "The letter as it prints",
  "admin.accessions.gift_letter.in_cash": "in cash",
  "admin.accessions.gift_letter.by_cheque": "by cheque",
  "admin.accessions.gift_letter.by_card": "by card",
  "admin.accessions.gift_letter.by_bank_transfer": "by bank transfer",
  "admin.accessions.gift_letter.in_kind": "in kind",
  "admin.accessions.gift_letter.of_amount": "of {amount}",
  "admin.accessions.gift_letter.cheque_cheque_number": "(cheque {chequeNumber})",
  "admin.accessions.gift_letter.dear_donor": "Dear {donor},",
  "admin.accessions.gift_letter.on_behalf_of_organization_name_thank":
    "On behalf of {organizationName}, thank you for your generous gift{amount}",
  "admin.accessions.gift_letter.received_on_received_on_what_cheque":
    "received on {receivedOn}{what}{cheque}.",
  "admin.accessions.gift_letter.your_support_keeps_our_community_s":
    "Your support keeps our community's history safe for the people who come after us.",
  "admin.accessions.gift_letter.please_keep_this_letter_as_your":
    "Please keep this letter as your receipt. No goods or services were provided in exchange for this gift.",
  "admin.accessions.gift_letter.with_thanks": "With thanks,",
  "admin.accessions.gift_letter.friend": "Friend",
  "admin.accessions.gift_letter.donor": "Donor",
  "admin.accessions.giving.memberships": "Memberships",
  "admin.accessions.giving.this_couldn_t_be_loaded": "This couldn't be loaded. Try again later.",
  "admin.accessions.giving.loading": "Loading…",
  "admin.accessions.giving.memberships_aren_t_yours_to": "Memberships aren't yours to see here.",
  "admin.accessions.giving.no_memberships_yet": "No memberships yet.",
  "admin.accessions.giving.never_expires": " · never expires",
  "admin.accessions.giving.gifts": "Gifts",
  "admin.accessions.giving.gifts_aren_t_yours_to": "Gifts aren't yours to see here.",
  "admin.accessions.giving.no_gifts_recorded_yet": "No gifts recorded yet.",
  "admin.accessions.giving.amount_hidden": "Amount hidden",
  "admin.accessions.giving.not_yet_thanked": " · not yet thanked",
  "admin.accessions.giving.anonymous": " · anonymous",
  "admin.accessions.giving.voided": " · voided",
  "admin.accessions.giving.pledges": "Pledges",
  "admin.accessions.giving.pledges_aren_t_yours_to": "Pledges aren't yours to see here.",
  "admin.accessions.giving.no_pledges": "No pledges.",
  "admin.accessions.giving.volunteering": "Volunteering",
  "admin.accessions.giving.volunteering_isn_t_yours_to": "Volunteering isn't yours to see here.",
  "admin.accessions.giving.not_recorded_as_a_volunteer": "Not recorded as a volunteer.",
  "admin.accessions.giving.no_membership_levels_are_set":
    "No membership levels are set up yet (System settings).",
  "admin.accessions.giving.add_a_membership": "Add a membership",
  "admin.accessions.giving.level": "Level",
  "admin.accessions.giving.joined_yyyy_mm_dd": "Joined (YYYY-MM-DD)",
  "admin.accessions.giving.expires_yyyy_mm_dd_optional": "Expires (YYYY-MM-DD, optional)",
  "admin.accessions.giving.add_membership": "Add membership",
  "admin.accessions.giving.record_a_gift": "Record a gift",
  "admin.accessions.giving.never_type_a_card_or":
    "Never type a card or account number: Oculus records payments, it takes none.",
  "admin.accessions.giving.received_yyyy_mm_dd": "Received (YYYY-MM-DD)",
  "admin.accessions.giving.amount": "Amount",
  "admin.accessions.giving.currency": "Currency",
  "admin.accessions.giving.how_it_was_paid": "How it was paid",
  "admin.accessions.giving.fund": "Fund",
  "admin.accessions.giving.record_gift": "Record gift",
  "admin.accessions.giving.log_volunteer_hours": "Log volunteer hours",
  "admin.accessions.giving.day_yyyy_mm_dd": "Day (YYYY-MM-DD)",
  "admin.accessions.giving.hours": "Hours",
  "admin.accessions.giving.task": "Task",
  "admin.accessions.giving.log_hours": "Log hours",
  "admin.accessions.giving.cash": "Cash",
  "admin.accessions.giving.cheque": "Cheque",
  "admin.accessions.giving.card": "Card",
  "admin.accessions.giving.bank_transfer": "Bank transfer",
  "admin.accessions.giving.online": "Online",
  "admin.accessions.giving.in_kind": "In kind",
  "admin.accessions.giving.other": "Other",
  "admin.accessions.giving.not_saved_your_role_doesn_t":
    "Not saved: your role doesn't include this (Donor relations, and Finances for amounts).",
  "admin.accessions.giving.not_saved_messages": "Not saved: {messages}",
  "admin.accessions.giving.not_saved_problem": "Not saved. {problem}",
  "admin.accessions.giving.expires_expires_on": "expires {expiresOn}",
  "admin.accessions.giving.level_key_joined_joined_on_what":
    "{levelKey} · joined {joinedOn}{what} · {status}",
  "admin.accessions.giving.thanked_acknowledged_on": "thanked {acknowledgedOn}",
  "admin.accessions.giving.letter_for_the_gift_of_received": "Letter for the gift of {receivedOn}",
  "admin.accessions.giving.n_payments_schedule":
    "{installments, plural, one {at once} other {# payments, {schedule}}}",
  "admin.accessions.giving.overdue_overdue": "{overdue} overdue",
  "admin.accessions.giving.next_next_due_on": "next {nextDueOn}",
  "admin.accessions.giving.paid_paid_remaining_to_go_what":
    "paid {paid}, {remaining} to go{what}{what2}",
  "admin.accessions.giving.active": "Active",
  "admin.accessions.giving.inactive": "Inactive",
  "admin.accessions.giving.what_volunteer_what2": "{what} volunteer{what2}.",
  "admin.accessions.giving.total_hours_number_hours_in_all": "{totalHours, number} hours in all.",
  "admin.accessions.giving.worked_on_hours_h_task_what": "{workedOn} · {hours} h · {task}{what}",
  "admin.accessions.giving.the_membership_is_saved": "The membership is saved.",
  "admin.accessions.giving.choose": "Choose…",
  "admin.accessions.giving.the_gift_is_recorded": "The gift is recorded.",
  "admin.accessions.giving.none": "None",
  "admin.accessions.giving.the_hours_are_logged": "The hours are logged.",
  "admin.accessions.giving_setup.this_couldn_t_be_loaded": "This couldn't be loaded.",
  "admin.accessions.giving_setup.loading": "Loading…",
  "admin.accessions.giving_setup.these_aren_t_yours_to": "These aren't yours to see.",
  "admin.accessions.giving_setup.none_yet": "None yet.",
  "admin.accessions.giving_setup.retired": " · retired",
  "admin.accessions.giving_setup.key": "Key",
  "admin.accessions.giving_setup.lower_case_letters_digits_and":
    "Lower case letters, digits and underscores; it never changes.",
  "admin.accessions.giving_setup.name": "Name",
  "admin.accessions.giving_setup.add": "Add",
  "admin.accessions.giving_setup.volunteer_hours_by_year": "Volunteer hours by year",
  "admin.accessions.giving_setup.only_people_who_see_donors":
    "Only people who see donors on every site see the whole organization's hours.",
  "admin.accessions.giving_setup.no_hours_logged_yet": "No hours logged yet.",
  "admin.accessions.giving_setup.year": "Year",
  "admin.accessions.giving_setup.hours": "Hours",
  "admin.accessions.giving_setup.volunteers": "Volunteers",
  "admin.accessions.giving_setup.members_due_to_renew_next": "Members due to renew (next 30 days)",
  "admin.accessions.giving_setup.memberships_aren_t_yours_to": "Memberships aren't yours to see.",
  "admin.accessions.giving_setup.nobody_is_due_to_renew": "Nobody is due to renew.",
  "admin.accessions.giving_setup.no_email_saved": " · no email saved",
  "admin.accessions.giving_setup.a_note_for_the_reminder": "A note for the reminder (optional)",
  "admin.accessions.giving_setup.plain_text_how_to_renew":
    "Plain text: how to renew, say. Never a card or account number.",
  "admin.accessions.giving_setup.mailing_lists": "Mailing lists",
  "admin.accessions.giving_setup.a_spreadsheet_csv_for_printing":
    "A spreadsheet (CSV) for printing labels or an email service of your own. It holds private details: keep it safe and delete it when you are done. Lists stop at 5,000 people (500 for someone who sees donors on only some sites).",
  "admin.accessions.giving_setup.download_members": "Download members",
  "admin.accessions.giving_setup.download_every_saved_contact": "Download every saved contact",
  "admin.accessions.giving_setup.gifts_by_year": "Gifts by year",
  "admin.accessions.giving_setup.only_people_with_finances_on":
    "Only people with Finances on every site see these totals.",
  "admin.accessions.giving_setup.no_gifts_recorded_yet": "No gifts recorded yet.",
  "admin.accessions.giving_setup.given": "Given",
  "admin.accessions.giving_setup.gifts": "Gifts",
  "admin.accessions.giving_setup.giving_setup_and_totals": "Giving setup and totals",
  "admin.accessions.giving_setup.membership_levels_funds_and_campaigns":
    "Membership levels, funds and campaigns, and the hours volunteers gave. Amounts show only to people with the Finances permission; totals only to those who see every gift.",
  "admin.accessions.giving_setup.membership_levels": "Membership levels",
  "admin.accessions.giving_setup.funds": "Funds",
  "admin.accessions.giving_setup.campaigns": "Campaigns",
  "admin.accessions.giving_setup.not_saved_your_role_doesn_t":
    "Not saved: your role doesn't include this (levels are system managers'; funds and campaigns need Finances).",
  "admin.accessions.giving_setup.not_saved_messages": "Not saved: {messages}",
  "admin.accessions.giving_setup.not_saved_problem": "Not saved. {problem}",
  "admin.accessions.giving_setup.dues_dues": "dues {dues}",
  "admin.accessions.giving_setup.goal_goal": "goal {goal}",
  "admin.accessions.giving_setup.nothing_yet": "nothing yet",
  "admin.accessions.giving_setup.given_what": "given {what}",
  "admin.accessions.giving_setup.definition_is_retired": "{definition} is retired.",
  "admin.accessions.giving_setup.retire_definition": "Retire {definition}",
  "admin.accessions.giving_setup.add_to_title": "Add to {title}",
  "admin.accessions.giving_setup.added": "Added.",
  "admin.accessions.giving_setup.ends_expires_on": "ends {expiresOn}",
  "admin.accessions.giving_setup.reminded_last_reminded_at": "reminded {lastRemindedAt}",
  "admin.accessions.giving_setup.skipped_number_not_sent": "{skipped, number} not sent",
  "admin.accessions.giving_setup.sent_sent_what": "{sent} sent{what}.",
  "admin.accessions.giving_setup.not_sent_oculus_has_no_email":
    "Not sent: Oculus has no email set up.",
  "admin.accessions.giving_setup.send_reminders_to_with_email_number":
    "Send reminders to {withEmail, number} with an email",
  "admin.accessions.giving_setup.level": "Level",
  "admin.accessions.giving_setup.email": "Email",
  "admin.accessions.giving_setup.phone": "Phone",
  "admin.accessions.giving_setup.address": "Address",
  "admin.accessions.giving_setup.people_number_people_in_the_list":
    "{people, number} people in the list.",
  "admin.accessions.giving_setup.donors": "Donors",
  "admin.accessions.giving_setup.not_downloaded_role":
    "Not downloaded: your role doesn't include this (levels are system managers'; funds and campaigns need Finances).",
  "admin.accessions.giving_setup.not_downloaded": "Not downloaded. {messages}",
  "admin.accessions.held_back.records_held_back": "Records held back",
  "admin.accessions.held_back.withdrawing": "Withdrawing…",
  "admin.accessions.held_back.you_may_not_unpublish_records_ask":
    "You may not unpublish records. Ask someone who may publish to withdraw it.",
  "admin.accessions.held_back.it_can_t_be_found_or": "It can't be found, or you can't see it.",
  "admin.accessions.held_back.it_changed_just_now_try_again": "It changed just now. Try again.",
  "admin.accessions.held_back.record_id": "Record {id}",
  "admin.accessions.held_back.withdrawn_it_is_unpublished_now": "Withdrawn: it is unpublished now.",
  "admin.accessions.held_back.it_isn_t_published_any_more":
    "It isn't published any more: nothing to withdraw.",
  "admin.accessions.held_back.n_published_records_are_held_back":
    "{count, plural, one {# published record is held back now} other {# published records are held back now}}",
  "admin.accessions.held_back.this_accession_now_holds_these_records":
    "This accession now holds {count, plural, one {this record} other {these records}} back from the public: the public sites stop showing {count, plural, one {it} other {them}}, but {count, plural, one {it is} other {they are}} still marked published. You can withdraw {count, plural, one {it} other {them}} to mark {count, plural, one {it} other {them}} unpublished too, or leave {count, plural, one {it} other {them}} as {count, plural, one {it is} other {they are}}.",
  "admin.accessions.held_back.withdraw_id": "Withdraw {id}",
  "admin.accessions.held_back.id_wasn_t_withdrawn_outcome": "{id} wasn't withdrawn. {outcome}",
  "admin.accessions.held_back.withdraw_all_left_number": "Withdraw all {left, number}",
  "admin.accessions.printouts.accession_register": "Accession register",
  "admin.accessions.printouts.every_accession_in_the_order":
    "Every accession in the order it arrived, with its deed of gift: the record of what came in, from whom and when. Print it for the files or download it as a spreadsheet.",
  "admin.accessions.printouts.loading_the_whole_register": "Loading the whole register…",
  "admin.accessions.printouts.received_from": "Received from",
  "admin.accessions.printouts.a_day_such_as_2026":
    "A day such as 2026-01-31. Leave empty to start at the first accession.",
  "admin.accessions.printouts.received_to": "Received to",
  "admin.accessions.printouts.a_day_such_as_2026_2":
    "A day such as 2026-12-31. Leave empty to go to the latest.",
  "admin.accessions.printouts.print_the_register": "Print the register",
  "admin.accessions.printouts.download_as_csv": "Download as CSV",
  "admin.accessions.printouts.no_accessions_received_in_these":
    "No accessions received in these days.",
  "admin.accessions.printouts.no_deaccessions":
    "Deaccessions couldn't be read, so the last column is empty.",
  "admin.accessions.printouts.accessions_in_the_order_received": "Accessions in the order received",
  "admin.accessions.printouts.staff_only_this_register_names":
    "Staff only: this register names donors. Keep printed copies with the accession files.",
  "admin.accessions.printouts.no_such_accession": "No such accession",
  "admin.accessions.printouts.thank_you_letter": "Thank-you letter",
  "admin.accessions.printouts.this_accession_doesn_t_exist":
    "This accession doesn't exist, or you can't see it.",
  "admin.accessions.printouts.loading": "Loading…",
  "admin.accessions.printouts.the_donor_s_saved_address":
    "The donor's saved address isn't shown to you, so the letter starts without it. Type it in below.",
  "admin.accessions.printouts.date": "Date",
  "admin.accessions.printouts.name_and_address": "Name and address",
  "admin.accessions.printouts.one_line_each_as_it": "One line each, as it goes on the envelope.",
  "admin.accessions.printouts.greeting": "Greeting",
  "admin.accessions.printouts.letter": "Letter",
  "admin.accessions.printouts.leave_an_empty_line_between":
    "Leave an empty line between paragraphs.",
  "admin.accessions.printouts.closing": "Closing",
  "admin.accessions.printouts.signed_by": "Signed by",
  "admin.accessions.printouts.their_title": "Their title",
  "admin.accessions.printouts.such_as_collections_manager_optional":
    "Such as Collections manager. Optional.",
  "admin.accessions.printouts.print_the_letter": "Print the letter",
  "admin.accessions.printouts.start_again": "Start again",
  "admin.accessions.printouts.the_letter_as_it_prints": "The letter as it prints",
  "admin.accessions.printouts.all_accessions": "All accessions",
  "admin.accessions.printouts.from_from": "from {from}",
  "admin.accessions.printouts.to_to": "to {to}",
  "admin.accessions.printouts.received_what_what2": "Received {what}{what2}",
  "admin.accessions.printouts.accessions": "Accessions",
  "admin.accessions.printouts.this_register_stops_at_the_first":
    "This register stops at the first {accessions, number} accessions Oculus could gather at once; the oldest may be missing.",
  "admin.accessions.printouts.organization_name_accession_register":
    "{organizationName}: accession register",
  "admin.accessions.printouts.range_n_accessions_printed_today_by":
    "{range} · {count, plural, one {# accession} other {# accessions}} · Printed {today} by {displayName}",
  "admin.accessions.printouts.accession": "Accession",
  "admin.accessions.printouts.a_letter_thanking_source_agent_for":
    "A letter thanking {sourceAgent} for accession {number}. Change any of it, then print it on your letterhead or save it as a PDF from the print window. Oculus doesn't keep the letter.",
  "admin.accessions.printouts.the_donor_s_saved_address_couldn":
    "The donor's saved address couldn't be read, so the letter starts without it. {problem}",
  "admin.accessions.refusal.loading": "Loading…",
  "admin.accessions.signed_forms.signed_forms": "Signed forms",
  "admin.accessions.signed_forms.donor": "Donor",
  "admin.accessions.signed_forms.signed": "Signed",
  "admin.accessions.signed_forms.state": "State",
  "admin.accessions.signed_forms.no_name_given": "(no name given)",
  "admin.accessions.signed_forms.deeds_of_gift_donors_signed":
    "Deeds of gift donors signed online. Review each one with the accession it belongs to; its signed PDF is then kept with that accession.",
  "admin.accessions.signed_forms.no_signed_forms_are_waiting":
    "No signed forms are waiting for review.",
  "admin.accessions.signed_forms.the_signed_pdf_is_now":
    "The signed PDF is now kept with the accession.",
  "admin.accessions.signed_forms.the_signed_pdf_was_already":
    "The signed PDF was already kept with the accession.",
  "admin.accessions.signed_forms.open_the_accession": "Open the accession",
  "admin.accessions.signed_forms.review": "Review",
  "admin.accessions.signed_forms.check_the_answers_and_the":
    "Check the answers and the signature, then choose the accession these materials came in with. A review is final.",
  "admin.accessions.signed_forms.accession": "Accession",
  "admin.accessions.signed_forms.from_its_link":
    "Chosen because the donor's link was made for it. Choose another if that is wrong.",
  "admin.accessions.signed_forms.choose_an_accession": "Choose an accession",
  "admin.accessions.signed_forms.the_accessions_can_t_be":
    "The accessions can't be listed right now.",
  "admin.accessions.signed_forms.mark_reviewed": "Mark reviewed",
  "admin.accessions.signed_forms.reject": "Reject",
  "admin.accessions.signed_forms.file_the_pdf_on_the": "File the PDF on the accession",
  "admin.accessions.signed_forms.signed_form": "Signed form",
  "admin.accessions.signed_forms.a_deed_of_gift": "A deed of gift",
  "admin.accessions.signed_forms.all_signed_forms": "All signed forms",
  "admin.accessions.signed_forms.download_the_signed_pdf": "Download the signed PDF",
  "admin.accessions.signed_forms.this_record_no_longer_matches":
    "This record no longer matches what the donor signed: it was changed after signing. No copy is made of it. Tell whoever runs the server.",
  "admin.accessions.signed_forms.proof_of_signing": "Proof of signing",
  "admin.accessions.signed_forms.agreed_to_sign_electronically": "Agreed to sign electronically",
  "admin.accessions.signed_forms.received": "Received",
  "admin.accessions.signed_forms.from_address": "From address",
  "admin.accessions.signed_forms.not_recorded": "Not recorded",
  "admin.accessions.signed_forms.browser": "Browser",
  "admin.accessions.signed_forms.digest_sha_256": "Digest (SHA-256)",
  "admin.accessions.signed_forms.matches_the_record": "Matches the record.",
  "admin.accessions.signed_forms.doesn_t_match_the_record": "Doesn't match the record.",
  "admin.accessions.signed_forms.form_version": "Form version",
  "admin.accessions.signed_forms.waiting_for_review": "Waiting for review",
  "admin.accessions.signed_forms.reviewed": "Reviewed",
  "admin.accessions.signed_forms.rejected": "Rejected",
  "admin.accessions.signed_forms.agreed": "Agreed",
  "admin.accessions.signed_forms.not_agreed": "Not agreed",
  "admin.accessions.signed_forms.n_files": "{count, plural, one {# file} other {# files}}",
  "admin.accessions.signed_forms.drawn_signature_in_the_pdf": "Drawn signature (in the PDF)",
  "admin.accessions.signed_forms.this_server_doesn_t_keep_files":
    "This server doesn't keep files, so the signed PDF wasn't filed on the accession. Download it and keep it with the accession's papers.",
  "admin.accessions.signed_forms.the_organization_s_file_space_is":
    "The organization's file space is full, so the signed PDF wasn't filed. Free some space and file it again.",
  "admin.accessions.signed_forms.the_server_s_disk_is_too":
    "The server's disk is too full to keep the signed PDF. Ask whoever runs the server, then file it again.",
  "admin.accessions.signed_forms.the_signed_pdf_is_larger_than":
    "The signed PDF is larger than the server takes, so it wasn't filed. Download it and keep it with the accession's papers.",
  "admin.accessions.signed_forms.the_accession_already_has_as_many":
    "The accession already has as many files as it can keep, so the signed PDF wasn't filed.",
  "admin.accessions.signed_forms.this_form_no_longer_matches_what":
    "This form no longer matches what was signed, so no copy of it was filed.",
  "admin.accessions.signed_forms.the_signed_pdf_wasn_t_filed":
    "The signed PDF wasn't filed on the accession. Try filing it again.",
  "admin.accessions.signed_forms.n_signed_forms_are_waiting_for":
    "{count, plural, one {# signed form is waiting for review.} other {# signed forms are waiting for review.}}",
  "admin.accessions.signed_forms.reviewed_or_rejected": "Reviewed or rejected",
  "admin.accessions.signed_forms.someone_has_reviewed_this_form_already":
    "Someone has reviewed this form already. Reload it to see what they decided.",
  "admin.accessions.signed_forms.reviewing_signed_forms_is_for_people":
    "Reviewing signed forms is for people with the Donor relations role, and for managers.",
  "admin.accessions.signed_forms.this_form_no_longer_exists_or":
    "This form no longer exists, or you can't see it.",
  "admin.accessions.signed_forms.choose_one_of_the_organization_s":
    "Choose one of the organization's accessions.",
  "admin.accessions.signed_forms.only_a_form_reviewed_with_an":
    "Only a form reviewed with an accession is filed on it.",
  "admin.accessions.signed_forms.signed_form_donor_name": "Signed form: {donorName}",
  "admin.accessions.signed_forms.signed_signed_at": "signed {signedAt}.",
  "admin.assistant.claude_panel.claude": "Claude",
  "admin.assistant.claude_panel.conversation": "Conversation",
  "admin.assistant.claude_panel.close": "Close",
  "admin.assistant.claude_panel.ask_claude_to_find_catalog":
    "Ask Claude to find, catalog or fix records, attach files, set up a site or build its pages. It can only do what you may do, and changes wait for you to press Confirm.",
  "admin.assistant.claude_panel.changes_waiting_for_you": "Changes waiting for you",
  "admin.assistant.claude_panel.claude_wants_to": "Claude wants to:",
  "admin.assistant.claude_panel.changes_what_the_public_sees":
    " (changes what the public sees or can't easily be undone)",
  "admin.assistant.claude_panel.confirm": "Confirm",
  "admin.assistant.claude_panel.cancel": "Cancel",
  "admin.assistant.claude_panel.confirm_or_cancel_the_waiting":
    "Confirm or cancel the waiting changes first.",
  "admin.assistant.claude_panel.claude_is_working": "Claude is working…",
  "admin.assistant.claude_panel.message_to_claude": "Message to Claude",
  "admin.assistant.claude_panel.send": "Send",
  "admin.assistant.claude_panel.file_attachment": "file {attachment}",
  "admin.assistant.claude_panel.record_record_id": "record {recordId}…",
  "admin.assistant.claude_panel.as_state": "as {state}",
  "admin.assistant.claude_panel.claude_is_off_for_you_right":
    "Claude is off for you right now. A system manager can turn it on in System settings › Claude.",
  "admin.assistant.claude_panel.claude_couldn_t_be_reached_check":
    "Claude couldn't be reached. Check the internet connection and try again.",
  "admin.assistant.claude_panel.anthropic_refused_the_organization_s_api":
    "Anthropic refused the organization's API key. A system manager needs to replace it.",
  "admin.assistant.claude_panel.claude_is_busy_just_now_try":
    "Claude is busy just now. Try again in a minute.",
  "admin.assistant.claude_panel.claude_declined_to_help_with_that":
    "Claude declined to help with that.",
  "admin.assistant.claude_panel.something_went_wrong_talking_to_claude":
    "Something went wrong talking to Claude. Try again.",
  "admin.assistant.claude_panel.claude_stopped_after_many_steps_say":
    "Claude stopped after many steps. Say “go on” to let it continue.",
  "admin.assistant.claude_panel.new_conversation": "New conversation",
  "admin.assistant.claude_panel.to_confirm_claude_s_changes": "To confirm Claude's changes",
  "admin.assistant.claude_panel.files_added": "Files: {added}",
  "admin.assistant.claude_panel.add_files": "Add files",
  "admin.assistant.claude_panel.used_replace_all": "Used: {replaceAll}",
  "admin.assistant.connections.connect_claude": "Connect Claude",
  "admin.assistant.connections.there_is_no_connection_request":
    "There is no connection request here.",
  "admin.assistant.connections.loading": "Loading…",
  "admin.assistant.connections.this_request_has_expired_or":
    "This request has expired or was already answered. Start again from Claude.",
  "admin.assistant.connections.connect_claude_to_oculus": "Connect Claude to Oculus",
  "admin.assistant.connections.what_claude_may_do": "What Claude may do",
  "admin.assistant.connections.the_claude_connector_is_off":
    "The Claude connector is off for this organization. Ask a system manager to turn it on in System settings › Claude.",
  "admin.assistant.connections.you_don_t_have_a":
    "You don't have a Claude level yet. Ask a system manager to give you one in System settings › Claude.",
  "admin.assistant.connections.claude_can_never_do_more":
    "Claude can never do more than you can, and never more than your Claude level allows:",
  "admin.assistant.connections.access": "Access",
  "admin.assistant.connections.allow": "Allow",
  "admin.assistant.connections.cancel": "Cancel",
  "admin.assistant.connections.going_back_to_claude": "Going back to Claude…",
  "admin.assistant.connections.no_connections": "No connections.",
  "admin.assistant.connections.person": "Person",
  "admin.assistant.connections.app": "App",
  "admin.assistant.connections.connected": "Connected",
  "admin.assistant.connections.last_used": "Last used",
  "admin.assistant.connections.disconnect": "Disconnect",
  "admin.assistant.connections.never": "never",
  "admin.assistant.connections.claude_connections": "Claude connections",
  "admin.assistant.connections.claude_apps_you_connected_to":
    'Claude apps you connected to Oculus with "Sign in with Oculus". Disconnect one and it stops working at once; connect again from Claude to use it again.',
  "admin.assistant.connections.your_connections": "Your connections",
  "admin.assistant.connections.read_only": "Read only",
  "admin.assistant.connections.search_and_read_records_sites_files":
    "Search and read records, sites, files and Problems. No changes.",
  "admin.assistant.connections.read_and_make_changes": "Read and make changes",
  "admin.assistant.connections.also_create_and_edit_records_and":
    "Also create and edit records and drafts. Nothing is published or deleted.",
  "admin.assistant.connections.everything_my_claude_level_allows":
    "Everything my Claude level allows",
  "admin.assistant.connections.also_publish_withdraw_delete_and_change":
    "Also publish, withdraw, delete and change site settings. Claude asks you before each of these.",
  "admin.assistant.connections.oculus_doesn_t_know_the_app":
    "Oculus doesn't know the app that sent you here. Remove the Oculus connector in Claude and add it again.",
  "admin.assistant.connections.the_app_asked_to_send_you":
    "The app asked to send you back somewhere it didn't register. Nothing was connected.",
  "admin.assistant.connections.the_app_s_request_was_incomplete":
    "The app's request was incomplete or used a sign-in method Oculus doesn't allow. Nothing was connected.",
  "admin.assistant.connections.everything_you_may_do_yourself": "everything you may do yourself",
  "admin.assistant.connections.n_chosen_sites_with_the_abilities":
    "{sites, plural, one {# chosen site} other {# chosen sites}}, with the abilities your system manager ticked",
  "admin.assistant.connections.to_connect_claude_to_your_account":
    "To connect Claude to your account",
  "admin.assistant.connections.name_wants_to_work_in_oculus":
    "{name} wants to work in Oculus as you. When you allow it, you go back to {name2}.",
  "admin.assistant.connections.what_level_sites_with_a_site":
    "{what} {level}. Sites with a site password stay locked to it. Everything it does is in the Claude action log.",
  "admin.assistant.connections.ended_to_locale_date_string": "Ended {toLocaleDateString}",
  "admin.authorities.authorities.nothing": "Nothing",
  "admin.authorities.authorities.authorities": "Authorities",
  "admin.authorities.authorities.data_cleaning": "Data cleaning",
  "admin.authorities.authorities.link_typed_names": "Link typed names",
  "admin.authorities.authorities.kind": "Kind",
  "admin.authorities.authorities.needs_attention": "Needs attention",
  "admin.authorities.authorities.search_by_name": "Search by name",
  "admin.authorities.authorities.words_of_the_name_in": "Words of the name, in any order.",
  "admin.authorities.authorities.search": "Search",
  "admin.authorities.authorities.clear_search": "Clear search",
  "admin.authorities.authorities.this_site_has_more_of":
    "This site has more of these than the list can check at once: only the first 20,000 by name are shown, searched and checked.",
  "admin.authorities.authorities.loading_authorities": "Loading authorities…",
  "admin.authorities.authorities.load_them_again": "Load them again",
  "admin.authorities.authorities.none_match_try_other_words":
    "None match. Try other words, or show all.",
  "admin.authorities.authorities.name": "Name",
  "admin.authorities.authorities.used_by": "Used by",
  "admin.authorities.authorities.status": "Status",
  "admin.authorities.authorities.pages": "Pages",
  "admin.authorities.authorities.previous_page": "Previous page",
  "admin.authorities.authorities.next_page": "Next page",
  "admin.authorities.authorities.the_people_families_organizations_places_and":
    "The people, families, organizations, places and events of {siteName} that records link to as creators, donors, subjects and places. Find the ones that need attention, and see every record that uses each.",
  "admin.authorities.authorities.new_person_family_or_organization":
    "New person, family or organization",
  "admin.authorities.authorities.show_all": "Show all",
  "admin.authorities.authorities.the_authorities_couldn_t_be_loaded":
    "The authorities couldn't be loaded. {problem}",
  "admin.authorities.authorities.this_site_has_no_kind_yet": "This site has no {kind} yet.",
  "admin.authorities.authorities.kind_page_pages_number": "{kind}, page {pages, number}",
  "admin.authorities.authorities.n_records":
    "{linkedRecords, plural, one {# record} other {# records}}",
  "admin.authorities.authority_screen.back_to_authorities": "Back to authorities",
  "admin.authorities.authority_screen.loading": "Loading…",
  "admin.authorities.authority_screen.authority_not_found": "Authority not found",
  "admin.authorities.authority_screen.there_is_no_such_authority":
    "There is no such authority on this site, or it couldn't be loaded.",
  "admin.authorities.authority_screen.open_the_record": "Open the record",
  "admin.authorities.authority_screen.needs_attention": "Needs attention",
  "admin.authorities.authority_screen.related_people_families_and_organizations":
    "Related people, families and organizations",
  "admin.authorities.authority_screen.none_recorded_add_them_in":
    "None recorded. Add them in the record's relationship fields, on either record: each shows on both.",
  "admin.authorities.authority_screen.not_every_relationship_could_be":
    "Not every relationship could be listed here: there are too many, or reading them took too long.",
  "admin.authorities.authority_screen.records_that_use_it": "Records that use it",
  "admin.authorities.authority_screen.no_record_on_this_site":
    "No record on this site links to it.",
  "admin.authorities.authority_screen.record": "Record",
  "admin.authorities.authority_screen.field": "Field",
  "admin.authorities.authority_screen.shown_on_the_link_as": "Shown on the link as",
  "admin.authorities.authority_screen.relationship_from_this_side": "Relationship, from this side",
  "admin.authorities.authority_screen.status": "Status",
  "admin.authorities.authority_screen.pages": "Pages",
  "admin.authorities.authority_screen.previous_page": "Previous page",
  "admin.authorities.authority_screen.next_page": "Next page",
  "admin.authorities.authority_screen.n_links":
    "({staleLabels, plural, one {# link} other {# links}})",
  "admin.authorities.authority_screen.recorded_on_their_record": "(recorded on their record)",
  "admin.authorities.authority_screen.records_linking_to_title_page_pages":
    "Records linking to {title}, page {pages, number}",
  // The card a name opens (S-2870, S-2880), and the admin's photo viewer.
  "card.back": "Back to the list",
  "card.filed_under": "Filed under",
  "card.dates.to": "{a} to {b}",
  "card.dates.from": "From {a}",
  "card.dates.until": "Until {b}",
  "card.kind.person": "Person",
  "card.kind.family": "Family",
  "card.kind.organization": "Organization",
  "card.on_records": "{count, plural, =0 {On no records} one {On # record} other {On # records}}",
  "card.frame.see": "See the main picture: {title}",
  "card.photos.title": "Photos",
  "card.photos.title_n": "Photos ({count, number})",
  "card.photos.title_more": "Photos (the first {count, number})",
  "card.photos.see_all": "See all",
  "card.photos.see_fewer": "See fewer",
  "card.photos.add": "Add a photo",
  "card.photos.adding": "Adding…",
  "card.photos.added":
    "{count, plural, one {The photo was added. The public sees it once its own record is published.} other {# photos were added. The public sees each once its own record is published.}}",
  "card.photos.not_a_picture": "Choose a JPEG, PNG, GIF or WebP picture.",
  "card.photos.main": "Main picture",
  "card.photos.make_main": "Make this the main picture",
  "card.photos.change_part": "Change which part shows",
  "card.photos.none_agent": "No photos yet. Photos they are tagged in show up here by themselves.",
  "card.photos.none_other":
    "No photos yet. Photos of records that name it show up here by themselves.",
  "card.photos.open_record": "Open the photo's record",
  "card.photos.why_own": "Added to this record.",
  "card.photos.why_tagged": "Tagged in this photo.",
  "card.photos.why_linked": "A photo of a record that names it.",
  "card.part.title": "Which part of the photo shows?",
  "card.part.help":
    "Drag the frame over the photo, or use the sliders. The photo itself isn't changed.",
  "card.part.unreadable": "This photo couldn't be opened.",
  "card.part.size": "Size of the frame",
  "card.part.across": "Left to right",
  "card.part.down": "Top to bottom",
  "card.part.save": "Use this part",
  "card.uses.title": "Records that use this name",
  "card.uses.title_page": "Records that use this name, page {page, number}",
  "card.uses.none": "No record on this site uses this name yet.",
  "card.uses.shown_as": "Shown there as {name}",
  "card.uses.older": "Shown another way",
  "card.related.title": "Related people",
  "card.duplicates": "Duplicates",
  "card.attention.no_uri": "Not matched to a national name list yet.",
  "card.attention.no_uri_do": "Find a match",
  "card.attention.stale_label":
    "{count, plural, one {One link still shows this name another way.} other {# links still show this name another way.}}",
  "card.attention.stale_label_do": "Update it",
  "card.attention.stale_label_see": "See which",
  "card.attention.duplicate": "Another record here has the same name.",
  "card.attention.duplicate_do": "Find the duplicate",
  "card.attention.unused": "No record uses this name yet.",
  "card.attention.unused_do": "Link names already typed",
  "photoviewer.turn.label": "Turn the photo",
  "photoviewer.turn.left": "Turn left",
  "photoviewer.turn.right": "Turn right",
  "photoviewer.turn.flip": "Flip",
  "photoviewer.turn.by_hand": "Turn by hand",
  "photoviewer.turn.degrees": "{angle, plural, =0 {0 degrees} one {1 degree} other {# degrees}}",
  "photoviewer.turn.restore": "Restore",
  "photoviewer.turn.save": "Save",
  "photoviewer.turn.saved": "Saved. It shows this way everywhere now.",
  "photoviewer.turn.note_save":
    "Saving changes how it shows everywhere. The original file is never changed.",
  "photoviewer.turn.note_look": "This only changes what you see. Nothing is saved.",
  "photoviewer.turn.crop_off": "Turning by hand takes its crop off.",
  "photoviewer.photo": "Photo: {title}. Plus and minus zoom.",
  "photoviewer.zoom_in": "Zoom in",
  "photoviewer.zoom_out": "Zoom out",
  "photoviewer.close": "Close",
  "photoviewer.at": "Photo {at, number} of {count, number}",
  "photoviewer.show": "Show photo {at, number}: {title}",
  "photoviewer.previous": "Previous",
  "photoviewer.next": "Next",
  "admin.authorities.data_cleaning.data_cleaning": "Data cleaning",
  "admin.authorities.data_cleaning.back_to_authorities": "Back to authorities",
  "admin.authorities.data_cleaning.show": "Show",
  "admin.authorities.data_cleaning.look_each_heading_up_on":
    "Look each heading up on id.loc.gov and add its address (URI), or leave it when it has none, such as a heading built with subdivisions. Nomenclature 4.0 addresses are kept as https://nomenclature.info/nom/ and the term's number, and GNIS ones as USGS's page for the feature by its Feature ID.",
  "admin.authorities.data_cleaning.a_link_keeps_the_name":
    "A link keeps the name it was given when it was made. When the record it links to is renamed, update the label, or keep it if the difference is meant.",
  "admin.authorities.data_cleaning.loading": "Loading…",
  "admin.authorities.data_cleaning.nothing_to_clean_up_here": "Nothing to clean up here.",
  "admin.authorities.data_cleaning.heading": "Heading",
  "admin.authorities.data_cleaning.vocabulary": "Vocabulary",
  "admin.authorities.data_cleaning.used": "Used",
  "admin.authorities.data_cleaning.for_example": "For example",
  "admin.authorities.data_cleaning.record": "Record",
  "admin.authorities.data_cleaning.field": "Field",
  "admin.authorities.data_cleaning.label_on_the_link": "Label on the link",
  "admin.authorities.data_cleaning.name_of_the_record_it": "Name of the record it links to",
  "admin.authorities.data_cleaning.pages": "Pages",
  "admin.authorities.data_cleaning.previous_page": "Previous page",
  "admin.authorities.data_cleaning.next_page": "Next page",
  "admin.authorities.data_cleaning.lc_subject_headings": "LC Subject Headings",
  "admin.authorities.data_cleaning.lc_name_authority_file": "LC Name Authority File",
  "admin.authorities.data_cleaning.lc_genre_form_terms": "LC Genre/Form Terms",
  "admin.authorities.data_cleaning.headings_and_links_on_site_name":
    "Headings and links on {siteName} worth a second look. Nothing here changes a record: open one to fix it.",
  "admin.authorities.data_cleaning.library_of_congress_terms_with_no":
    "Library of Congress terms with no address",
  "admin.authorities.data_cleaning.link_labels_that_differ_from_the":
    "Link labels that differ from the name",
  "admin.authorities.data_cleaning.the_report_couldn_t_be_loaded":
    "The report couldn't be loaded. {problem}",
  "admin.authorities.data_cleaning.total_number_headings_with_no_address":
    "{total, number} headings with no address, page {pages, number}",
  "admin.authorities.data_cleaning.n_times_on_n_records":
    "{uses, plural, one {once} other {# times}} on {records, plural, one {# record} other {# records}}",
  "admin.authorities.data_cleaning.total_number_links_page_pages_number":
    "{total, number} links, page {pages, number}",
  "admin.authorities.eac_cpf_import.import_an_eac_cpf_file": "Import an EAC-CPF file",
  "admin.authorities.eac_cpf_import.an_authority_record_from_another":
    "An authority record from another archive's system (EAC-CPF 2.0 or 1.x) becomes a new draft here. Check it first: nothing is saved until you import it.",
  "admin.authorities.eac_cpf_import.there_is_no_template_for":
    "There is no template for people, families and organizations yet. A system manager adds one in Templates (Start from a standard: ISAAR(CPF)).",
  "admin.authorities.eac_cpf_import.template": "Template",
  "admin.authorities.eac_cpf_import.check_the_file": "Check the file",
  "admin.authorities.eac_cpf_import.close": "Close",
  "admin.authorities.eac_cpf_import.likely_the_same_as": "Likely the same as:",
  "admin.authorities.eac_cpf_import.what_the_import_says": "What the import says",
  "admin.authorities.eac_cpf_import.import_as_a_draft": "Import as a draft",
  "admin.authorities.eac_cpf_import.functions": "Functions it describes",
  "admin.authorities.eac_cpf_import.function_here": "already here, so not made again",
  "admin.authorities.eac_cpf_import.make_functions":
    "Also make a draft record for each function, linked to this one ({template})",
  "admin.authorities.eac_cpf_import.no_function_template":
    "They are kept by name only. To keep their dates and descriptions, a system manager first adds a function template in Templates (Start from a standard: Function (ISDF)).",
  "admin.authorities.eac_cpf_import.functions_left":
    "The draft was made. Some functions need a look:",
  "admin.authorities.eac_cpf_import.open_the_draft": "Open the draft",
  "admin.authorities.eac_cpf_import.file": "File",
  "admin.authorities.eac_cpf_import.it_becomes_a_draft_agent_type":
    "It becomes a draft {agentType}: {name}",
  "admin.authorities.eac_cpf_import.import_it_only_if_it_is":
    "Import it only if it is someone else.",
  "admin.authorities.link_names.link_them_to": "Link them to",
  "admin.authorities.link_names.the_record_s_id": "The record's ID",
  "admin.authorities.link_names.open_the_authority_and_copy":
    "Open the authority and copy the ID from its address.",
  "admin.authorities.link_names.linking": "Linking…",
  "admin.authorities.link_names.new_agent": "Nobody here yet: add them from this name",
  "admin.authorities.link_names.new_agent_type": "Who is it?",
  "admin.authorities.link_names.agent_type.person": "A person",
  "admin.authorities.link_names.agent_type.family": "A family",
  "admin.authorities.link_names.agent_type.organization": "An organization",
  "admin.authorities.link_names.new_agent_name": "Their name",
  "admin.authorities.link_names.new_agent_name_help":
    "As it should be filed, for a person surname first (Smith, Jane). Oculus first looks for similar names already here.",
  "admin.authorities.link_names.similar_found":
    "There may already be a record for this name. Pick it above to link to it, or add the new one anyway.",
  "admin.authorities.link_names.add_anyway": "Add “{name}” anyway and link",
  "admin.authorities.link_names.link_typed_names": "Link typed names",
  "admin.authorities.link_names.back_to_authorities": "Back to authorities",
  "admin.authorities.link_names.template": "Template",
  "admin.authorities.link_names.names_typed_in": "Names typed in",
  "admin.authorities.link_names.link_them_in": "Link them in",
  "admin.authorities.link_names.this_template_has_no_link":
    "This template has no link field to fill. Add one in Templates (a link to authorities) first.",
  "admin.authorities.link_names.choose_a_template_the_field":
    "Choose a template, the field where names were typed, and the link field to fill.",
  "admin.authorities.link_names.loading_names": "Loading names…",
  "admin.authorities.link_names.no_names_left_to_link":
    "No names left to link in this field: every record with one already links somewhere.",
  "admin.authorities.link_names.this_template_has_more_records":
    "This template has more records than are read at once: link these, then look again.",
  "admin.authorities.link_names.pages": "Pages",
  "admin.authorities.link_names.previous_page": "Previous page",
  "admin.authorities.link_names.look_again": "Look again",
  "admin.authorities.link_names.next_page": "Next page",
  "admin.authorities.link_names.a_person_family_or_organization":
    "a person, family or organization",
  "admin.authorities.link_names.a_place": "a place",
  "admin.authorities.link_names.an_event": "an event",
  "admin.authorities.link_names.an_object": "an object",
  "admin.authorities.link_names.an_archival_description": "an archival description",
  "admin.authorities.link_names.a_digital_file_record": "a digital file record",
  "admin.authorities.link_names.a_record_of_kind_kind": "a record of kind “{kind}”",
  "admin.authorities.link_names.you_may_not_edit_this_record": "You may not edit this record.",
  "admin.authorities.link_names.saved_saved": "{saved} saved",
  "admin.authorities.link_names.proposed_sent_for_review": "{proposed} sent for review",
  "admin.authorities.link_names.skipped_left_as_they_were_they":
    "{skipped} left as they were (they already link to another record)",
  "admin.authorities.link_names.changed_since_left_as_they_were":
    "{changedSince} left as they were (their name was changed since the list was read)",
  "admin.authorities.link_names.failed_number_not_saved": "{failed, number} not saved",
  "admin.authorities.link_names.nothing_needed_changing": "Nothing needed changing.",
  "admin.authorities.link_names.the_first_records_number_are_linked":
    "the first {records, number} are linked at a time",
  "admin.authorities.link_names.typed_as_names_on_n_records":
    "Typed as {names} on {recordCount, plural, one {# record} other {# records}}{what}.",
  "admin.authorities.link_names.and_records_number_more": "and {records, number} more",
  "admin.authorities.link_names.another_record_paste_its_id": "Another record (paste its ID)",
  "admin.authorities.link_names.choose": "Choose…",
  "admin.authorities.link_names.title_is_kind_this_field_links":
    "“{title}” is {kind}; this field links to {linkKinds}. Nothing was changed.",
  "admin.authorities.link_names.the_record_to_link_to": "The record to link to",
  "admin.authorities.link_names.link_these_n_records":
    "Link {count, plural, one {this record} other {these # records}}",
  "admin.authorities.link_names.n_records_with_a_name_to":
    "{count, plural, one {# record with a name to link is left out: a change of it is waiting for review.} other {# records with a name to link are left out: a change of each is waiting for review.}} Approve, reject or withdraw those changes, then look again.",
  "admin.authorities.link_names.names_typed_as_plain_text_on":
    "Names typed as plain text on {siteName}'s records, grouped when they are likely one person, family, organization, place or event. Link each group to its authority: every record is saved as an ordinary edit, with its history, and sent for review where your organization asks for it. The link shows the authority's own name; the typed text stays as it is.",
  "admin.authorities.link_names.the_names_couldn_t_be_loaded":
    "The names couldn't be loaded. {problem}",
  "admin.authorities.merge_panel.merged": "Merged",
  "admin.authorities.merge_panel.undo_the_merge": "Undo the merge",
  "admin.authorities.merge_panel.merge_a_duplicate_into_this": "Merge a duplicate into this one",
  "admin.authorities.merge_panel.every_record_that_links_to":
    "Every record that links to the duplicate will link to this one instead, and its names are kept here as variant names. You can undo it while those records haven't changed again.",
  "admin.authorities.merge_panel.find_the_duplicate_by_name": "Find the duplicate by name",
  "admin.authorities.merge_panel.find": "Find",
  "admin.authorities.merge_panel.no_other_record_of_this":
    "No other record of this kind has that name here.",
  "admin.authorities.merge_panel.possible_duplicates": "Possible duplicates",
  "admin.authorities.merge_panel.confirm_the_merge": "Confirm the merge",
  "admin.authorities.merge_panel.merge": "Merge",
  "admin.authorities.merge_panel.cancel": "Cancel",
  "admin.authorities.merge_panel.title_was_merged_into_this_one":
    "{title} was merged into this one{moved, plural, one {: 1 record's link moved.} other {: # records' links moved.}} It stays as an unused record; delete it when you are sure.",
  "admin.authorities.merge_panel.merge_title_into_this_one": "Merge {title} into this one",
  "admin.authorities.merge_panel.used_by_linked_records_number": "used by {linkedRecords, number}",
  "admin.authorities.merge_panel.merge_name_into_name2": "Merge {name} into {name2}?",
  "admin.authorities.queries.people_families_and_organizations":
    "People, families and organizations",
  "admin.authorities.queries.places": "Places",
  "admin.authorities.queries.events": "Events",
  "admin.authorities.queries.no_identifier_uri": "No identifier URI",
  "admin.authorities.queries.link_labels_differ": "Link labels differ",
  "admin.authorities.queries.likely_duplicate": "Likely duplicate",
  "admin.authorities.queries.not_used": "Not used",
  "admin.authorities.queries.not_tied_to_an_authority_file":
    "Not tied to an authority file (Library of Congress, VIAF, Wikidata, GNIS and others): add its address in a link field.",
  "admin.authorities.queries.some_records_still_show_an_older":
    "Some records still show an older name for it on their links. Open them to update the label, or keep it if the difference is meant.",
  "admin.authorities.queries.another_record_here_has_the_same":
    "Another record here has the same name in another order or form. Check whether they are the same, and keep one.",
  "admin.authorities.queries.no_record_on_this_site_links":
    "No record on this site links to it yet.",
  "admin.collections.collections.collections": "Collections",
  "admin.collections.collections.new_collection": "New collection",
  "admin.collections.collections.search_by_title": "Search by title",
  "admin.collections.collections.words_of_the_title_in": "Words of the title, in any order.",
  "admin.collections.collections.search": "Search",
  "admin.collections.collections.clear_search": "Clear search",
  "admin.collections.collections.loading_collections": "Loading collections…",
  "admin.collections.collections.load_them_again": "Load them again",
  "admin.collections.collections.this_site_has_no_collections": "This site has no collections yet.",
  "admin.collections.collections.make_one_with_new_collection":
    " Make one with New collection, or import a finding aid.",
  "admin.collections.collections.none_match_try_other_words": "None match. Try other words.",
  "admin.collections.collections.title": "Title",
  "admin.collections.collections.level": "Level",
  "admin.collections.collections.identifier": "Identifier",
  "admin.collections.collections.below_it": "Below it",
  "admin.collections.collections.status": "Status",
  "admin.collections.collections.none": "None",
  "admin.collections.collections.pages": "Pages",
  "admin.collections.collections.previous_page": "Previous page",
  "admin.collections.collections.next_page": "Next page",
  "admin.collections.collections.loading_the_collection": "Loading the collection…",
  "admin.collections.collections.unit_not_found": "Unit not found",
  "admin.collections.collections.collection": "Collection",
  "admin.collections.collections.there_is_no_such_archival":
    "There is no such archival unit on this site, or it isn't one you can see.",
  "admin.collections.collections.these_parts_couldn_t_be":
    "These parts couldn't be loaded. Press to try again.",
  "admin.collections.collections.loading": "Loading…",
  "admin.collections.collections.show_more_parts": "Show more parts",
  "admin.collections.collections.add_a_part": "Add a part",
  "admin.collections.collections.move": "Move",
  "admin.collections.collections.where_it_is": "Where it is",
  "admin.collections.collections.open_in_the_editor": "Open in the editor",
  "admin.collections.collections.parts": "Parts",
  "admin.collections.collections.nothing_is_filed_in_it": "Nothing is filed in it yet.",
  "admin.collections.collections.add_a_part_to_start": " Add a part to start its arrangement.",
  "admin.collections.collections.up_and_down_move_between":
    "Up and Down move between parts. Right opens a part, and then moves to its buttons; Left closes it. Enter opens it in the editor.",
  "admin.collections.collections.filed_in_a_unit_you_can": "filed in a unit you can't see here",
  "admin.collections.collections.the_fonds_and_collections_of_site":
    "The fonds and collections of {siteName}, with what is filed in each. Open one to see its series, files and items, add parts, or move them.",
  "admin.collections.collections.the_collections_couldn_t_be_loaded":
    "The collections couldn't be loaded. {problem}",
  "admin.collections.collections.collections_page_pages_number":
    "Collections, page {pages, number}",
  "admin.collections.collections.this_collection_couldn_t_be_loaded":
    "This collection couldn't be loaded. {problem}",
  "admin.collections.collections.couldn_t_load": "Couldn't load",
  "admin.collections.collections.loading_2": "Loading",
  "admin.collections.collections.close": "Close",
  "admin.collections.collections.open": "Open",
  "admin.collections.collections.add_a_part_to_title": "Add a part to {title}",
  "admin.collections.collections.move_title": "Move {title}",
  "admin.collections.collections.unit_unit2_below_it": "{unit} · {unit2} below it",
  "admin.collections.collections.parts_of_title": "Parts of {title}",
  "admin.collections.unit_panels.loading": "Loading…",
  "admin.collections.unit_panels.there_is_no_template_for":
    "There is no template for archival descriptions yet. A system manager adds templates.",
  "admin.collections.unit_panels.an_item_holds_nothing_add":
    "An item holds nothing: add parts to a file, series or collection.",
  "admin.collections.unit_panels.title_required": "Title (required)",
  "admin.collections.unit_panels.level": "Level",
  "admin.collections.unit_panels.a_collection_or_a_fonds":
    "A collection, or a fonds for everything from one source. Series, files and items go inside.",
  "admin.collections.unit_panels.template": "Template",
  "admin.collections.unit_panels.the_fields_the_description_has": "The fields the description has.",
  "admin.collections.unit_panels.it_is_saved_as_a":
    "It is saved as a draft and opens in the record editor, where you describe it.",
  "admin.collections.unit_panels.make_the_collection": "Make the collection",
  "admin.collections.unit_panels.make_the_part": "Make the part",
  "admin.collections.unit_panels.cancel": "Cancel",
  "admin.collections.unit_panels.choose_the_unit_it_goes":
    "Choose the unit it goes in, or the top level. Everything filed in it moves with it.",
  "admin.collections.unit_panels.find_a_unit_by_title": "Find a unit by title",
  "admin.collections.unit_panels.find": "Find",
  "admin.collections.unit_panels.finding_units": "Finding units…",
  "admin.collections.unit_panels.where_it_goes": "Where it goes",
  "admin.collections.unit_panels.no_other_units_here_yet": "No other units here yet.",
  "admin.collections.unit_panels.no_unit_matches_try_other": "No unit matches. Try other words.",
  "admin.collections.unit_panels.more_units_match_type_more":
    "More units match: type more of the title.",
  "admin.collections.unit_panels.move_it": "Move it",
  "admin.collections.unit_panels.someone_else_changed_this_unit_a":
    "Someone else changed this unit a moment ago. Try again: it will move as it is now.",
  "admin.collections.unit_panels.new_collection": "New collection",
  "admin.collections.unit_panels.add_a_part_to_title": "Add a part to {title}",
  "admin.collections.unit_panels.give_it_a_title": "Give it a title.",
  "admin.collections.unit_panels.saved_as_a_draft_describe_it":
    "Saved as a draft. Describe it here.",
  "admin.collections.unit_panels.the_templates_couldn_t_be_loaded":
    "The templates couldn't be loaded. {problem}",
  "admin.collections.unit_panels.what_this_part_is_inside_level":
    'What this part is inside {level} "{title}".',
  "admin.collections.unit_panels.not_saved_problem": "Not saved. {problem}",
  "admin.collections.unit_panels.choose_where_it_goes": "Choose where it goes.",
  "admin.collections.unit_panels.your_role_here_doesn_t_include":
    "Your role here doesn't include changing this unit.",
  "admin.collections.unit_panels.the_top_level": "the top level",
  "admin.collections.unit_panels.the_unit_chosen": "the unit chosen",
  "admin.collections.unit_panels.the_move_of_title_to_where":
    'The move of "{title}" to {where} waits for review: it is made when someone who may publish approves it.',
  "admin.collections.unit_panels.moved_title_to_the_top_level": 'Moved "{title}" to the top level.',
  "admin.collections.unit_panels.moved_title_into_where": 'Moved "{title}" into {where}.',
  "admin.collections.unit_panels.move_title": "Move {title}",
  "admin.collections.unit_panels.the_units_couldn_t_be_loaded":
    "The units couldn't be loaded. {problem}",
  "admin.collections.unit_panels.choices_number_units_to_choose_from":
    "{choices, number} units to choose from.",
  "admin.collections.unit_panels.choices_number_units_match": "{choices, number} units match.",
  "admin.collections.unit_panels.the_top_level_filed_in_nothing":
    "The top level (filed in nothing)",
  "admin.collections.unit_panels.not_moved_problem": "Not moved. {problem}",
  "admin.collections.queries.fonds": "Fonds",
  "admin.collections.queries.series": "Series",
  "admin.collections.queries.collection": "Collection",
  "admin.collections.queries.file": "File",
  "admin.collections.queries.item": "Item",
  "admin.collections.queries.more_than_2_000_parts": "more than 2,000 parts",
  "admin.collections.queries.n_parts": "{parts, plural, one {# part} other {# parts}}",
  "admin.collections.queries.more_than_2_000_units_and": "More than 2,000 units and items",
  "admin.collections.queries.nothing_yet": "Nothing yet",
  "admin.collections.queries.n_units": "{units, plural, one {# unit} other {# units}}",
  "admin.collections.queries.n_items": "{items, plural, one {# item} other {# items}}",
  "admin.components.organization_picker.which_organization_do_you_want":
    "Which organization do you want to work in?",
  "admin.components.auth_layout.oculus": "Oculus",
  "admin.deaccessions.deaccessions.deaccessions": "Deaccessions",
  "admin.deaccessions.deaccessions.deaccessions_completed_in_a_year":
    "Deaccessions completed in a year",
  "admin.deaccessions.deaccessions.year": "Year",
  "admin.deaccessions.deaccessions.download_it_as_a_pdf": "Download it as a PDF",
  "admin.deaccessions.deaccessions.give_the_year_as_four": "Give the year as four digits.",
  "admin.deaccessions.deaccessions.records_leaving_the_collection_proposed":
    "Records leaving the collection: proposed, decided by a second person or the board, disposed of and completed. Nothing is deleted; a completed deaccession's records are never published again.",
  "admin.deaccessions.deaccessions.loading_deaccessions": "Loading deaccessions…",
  "admin.deaccessions.deaccessions.no_deaccessions_yet": "No deaccessions yet.",
  "admin.deaccessions.deaccessions.deaccessions_newest_first": "Deaccessions, newest first",
  "admin.deaccessions.deaccessions.number": "Number",
  "admin.deaccessions.deaccessions.status": "Status",
  "admin.deaccessions.deaccessions.reason": "Reason",
  "admin.deaccessions.deaccessions.proposed": "Proposed",
  "admin.deaccessions.deaccessions.records": "Records",
  "admin.deaccessions.deaccessions.download_the_year_report_as_a":
    "Download the {year} report as a spreadsheet (CSV)",
  "admin.deaccessions.deaccessions.propose_a_deaccession": "Propose a deaccession",
  "admin.deaccessions.deaccessions.the_deaccessions_couldn_t_be_loaded":
    "The deaccessions couldn't be loaded. {problem}",
  "admin.deaccessions.deaccessions.n_records": "{count, plural, one {# record} other {# records}}",
  "admin.deaccessions.deaccession_screen.propose_a_deaccession": "Propose a deaccession",
  "admin.deaccessions.deaccession_screen.records_that_should_leave_the":
    "Records that should leave the collection, and why. Someone else decides.",
  "admin.deaccessions.deaccession_screen.back_to_deaccessions": "Back to deaccessions",
  "admin.deaccessions.deaccession_screen.a_record_is_on_an":
    "A record is on an agreed loan or in a planned or installed exhibition: it can't be approved until that ends.",
  "admin.deaccessions.deaccession_screen.a_record_s_deed_of":
    "A record's deed of gift has restrictions. Someone who may read the deeds (Donor relations) reviews them and approves.",
  "admin.deaccessions.deaccession_screen.withdraw_its_published_records_from":
    "Withdraw its published records from the public sites before completing.",
  "admin.deaccessions.deaccession_screen.deaccession_number": "Deaccession number",
  "admin.deaccessions.deaccession_screen.reason": "Reason",
  "admin.deaccessions.deaccession_screen.the_case_for_it": "The case for it",
  "admin.deaccessions.deaccession_screen.proposed_on_yyyy_mm_dd": "Proposed on (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.the_donor": "The donor",
  "admin.deaccessions.deaccession_screen.told_on_yyyy_mm_dd": "Told on (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.notes": "Notes",
  "admin.deaccessions.deaccession_screen.records": "Records",
  "admin.deaccessions.deaccession_screen.none_yet": "None yet.",
  "admin.deaccessions.deaccession_screen.find_a_record_in_the": "Find a record in the catalog",
  "admin.deaccessions.deaccession_screen.parts_and_scans": "Parts and scans",
  "admin.deaccessions.deaccession_screen.records_filed_under_these_records":
    "Records filed under these records, or scans of them, that this deaccession doesn't name. They stay in the collection. While one is published or waiting for review, it can't be approved or completed: name it here (before approval), withdraw it or move it elsewhere first.",
  "admin.deaccessions.deaccession_screen.a_part_or_scan_is":
    "A part or scan is published or waiting for review.",
  "admin.deaccessions.deaccession_screen.a_scan": "a scan",
  "admin.deaccessions.deaccession_screen.a_part": "a part",
  "admin.deaccessions.deaccession_screen.the_decision": "The decision",
  "admin.deaccessions.deaccession_screen.someone_other_than_the_one":
    "Someone other than the one who proposed it approves it, or records the board's decision.",
  "admin.deaccessions.deaccession_screen.approved_by": "Approved by",
  "admin.deaccessions.deaccession_screen.the_board_decided_on_yyyy":
    "The board decided on (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.minute_or_resolution": "Minute or resolution",
  "admin.deaccessions.deaccession_screen.note_on_the_decision": "Note on the decision",
  "admin.deaccessions.deaccession_screen.i_have_read_the_deed":
    "I have read the deed's restrictions",
  "admin.deaccessions.deaccession_screen.why_it_is_rejected_when":
    "Why it is rejected (when rejecting)",
  "admin.deaccessions.deaccession_screen.how_it_leaves": "How it leaves",
  "admin.deaccessions.deaccession_screen.method": "Method",
  "admin.deaccessions.deaccession_screen.recipient": "Recipient",
  "admin.deaccessions.deaccession_screen.proceeds_sale_or_exchange": "Proceeds (sale or exchange)",
  "admin.deaccessions.deaccession_screen.restricted_to_acquisitions_or_the":
    "Restricted to acquisitions or the care of the collection.",
  "admin.deaccessions.deaccession_screen.currency_usd": "Currency (USD)",
  "admin.deaccessions.deaccession_screen.fund": "Fund",
  "admin.deaccessions.deaccession_screen.left_on_yyyy_mm_dd": "Left on (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.note_on_the_disposal": "Note on the disposal",
  "admin.deaccessions.deaccession_screen.deaccession_not_found": "Deaccession not found",
  "admin.deaccessions.deaccession_screen.there_is_no_such_deaccession":
    "There is no such deaccession, or it names a record you can't open.",
  "admin.deaccessions.deaccession_screen.loading": "Loading…",
  "admin.deaccessions.deaccession_screen.waiting_for_review": "waiting for review",
  "admin.deaccessions.deaccession_screen.saved": "Saved.",
  "admin.deaccessions.deaccession_screen.someone_else_saved_this_deaccession_since":
    "Someone else saved this deaccession since you opened it. Reload it to see their changes.",
  "admin.deaccessions.deaccession_screen.not_saved_problem": "Not saved. {problem}",
  "admin.deaccessions.deaccession_screen.deaccession_number_2": "Deaccession {number}",
  "admin.deaccessions.deaccession_screen.state_version_version": "{state} · version {version}",
  "admin.deaccessions.deaccession_screen.remove_id": "Remove {id}",
  "admin.deaccessions.deaccession_screen.add": "Add",
  "admin.deaccessions.deaccession_screen.title_what_of_under_id_workflow":
    "{title} ({what} of {underId}, {workflowState})",
  "admin.deaccessions.deaccession_screen.and_parts_not_shown_more_that":
    "And {partsNotShown} more that you can't see or that don't fit here.",
  "admin.deaccessions.deaccession_screen.me_as_the_second_person": "Me, as the second person",
  "admin.deaccessions.deaccession_screen.the_board_i_record_its_decision":
    "The board (I record its decision)",
  "admin.deaccessions.deaccession_screen.not_yet": "Not yet",
  "admin.deaccessions.deaccession_screen.yes_they_allow_this": "Yes, they allow this",
  "admin.deaccessions.deaccession_screen.not_decided_yet": "Not decided yet",
  "admin.deaccessions.deaccession_screen.saving": "Saving…",
  "admin.deaccessions.deaccession_screen.propose": "Propose",
  "admin.deaccessions.deaccession_screen.save": "Save",
  "admin.deaccessions.deaccession_screen.approve": "Approve",
  "admin.deaccessions.deaccession_screen.reject": "Reject",
  "admin.deaccessions.deaccession_screen.complete_it_has_left_the_collection":
    "Complete: it has left the collection",
  "admin.deaccessions.deaccession_screen.cancel_the_deaccession": "Cancel the deaccession",
  "admin.deaccessions.queries.outside_the_collecting_scope": "Outside the collecting scope",
  "admin.deaccessions.queries.a_duplicate": "A duplicate",
  "admin.deaccessions.queries.poor_condition_beyond_repair": "Poor condition beyond repair",
  "admin.deaccessions.queries.hazardous": "Hazardous",
  "admin.deaccessions.queries.lacks_provenance": "Lacks provenance",
  "admin.deaccessions.queries.repatriation": "Repatriation",
  "admin.deaccessions.queries.returned_to_its_owner": "Returned to its owner",
  "admin.deaccessions.queries.lost_or_stolen": "Lost or stolen",
  "admin.deaccessions.queries.better_cared_for_elsewhere": "Better cared for elsewhere",
  "admin.deaccessions.queries.a_legal_requirement": "A legal requirement",
  "admin.deaccessions.queries.other": "Other",
  "admin.deaccessions.queries.transfer_to_another_institution": "Transfer to another institution",
  "admin.deaccessions.queries.return_to_the_donor": "Return to the donor",
  "admin.deaccessions.queries.return_to_the_owner": "Return to the owner",
  "admin.deaccessions.queries.exchange": "Exchange",
  "admin.deaccessions.queries.sale": "Sale",
  "admin.deaccessions.queries.destruction": "Destruction",
  "admin.deaccessions.queries.recycling": "Recycling",
  "admin.deaccessions.queries.lost": "Lost",
  "admin.deaccessions.queries.stolen": "Stolen",
  "admin.deaccessions.queries.proposed": "Proposed",
  "admin.deaccessions.queries.approved": "Approved",
  "admin.deaccessions.queries.rejected": "Rejected",
  "admin.deaccessions.queries.cancelled": "Cancelled",
  "admin.deaccessions.queries.completed": "Completed",
  "admin.deaccessions.queries.the_donor_needn_t_be_told": "The donor needn't be told",
  "admin.deaccessions.queries.the_donor_is_to_be_told": "The donor is to be told",
  "admin.deaccessions.queries.the_donor_was_told": "The donor was told",
  "admin.deeds.deed_templates.deed_of_gift_templates": "Deed of gift templates",
  "admin.deeds.deed_templates.only_system_managers_and_donor":
    "Only system managers and Donor relations can work on deed of gift templates.",
  "admin.deeds.deed_templates.the_forms_donors_fill_in":
    "The forms donors fill in and sign. Starters ship as drafts: copy one, have your attorney review the wording, then approve your own.",
  "admin.deeds.deed_templates.new_blank_template": "New blank template",
  "admin.deeds.deed_templates.or_copy_a_starter": "Or copy a starter",
  "admin.deeds.deed_templates.copy_this_starter": "Copy this starter",
  "admin.deeds.deed_templates.loading": "Loading…",
  "admin.deeds.deed_templates.no_templates_yet": "No templates yet.",
  "admin.deeds.deed_templates.template": "Template",
  "admin.deeds.deed_templates.language": "Language",
  "admin.deeds.deed_templates.status": "Status",
  "admin.deeds.deed_templates.version": "Version",
  "admin.deeds.deed_templates.deed_of_gift_template": "Deed of gift template",
  "admin.deeds.deed_templates.there_is_no_such_template": "There is no such template.",
  "admin.deeds.deed_templates.untitled_template": "Untitled template",
  "admin.deeds.deed_templates.all_templates": "All templates",
  "admin.deeds.deed_templates.this_template_is_retired_it":
    "This template is retired: it can be read and copied, not changed.",
  "admin.deeds.deed_templates.title": "Title",
  "admin.deeds.deed_templates.a_language_tag_such_as": "A language tag, such as en, es or es-MX.",
  "admin.deeds.deed_templates.paper_only_no_electronic_signatures":
    "Paper only (no electronic signatures)",
  "admin.deeds.deed_templates.saving_and_approval": "Saving and approval",
  "admin.deeds.deed_templates.saving": "Saving…",
  "admin.deeds.deed_templates.save_draft": "Save draft",
  "admin.deeds.deed_templates.can_t_be_saved": "Can't be saved",
  "admin.deeds.deed_templates.save_the_draft_to_see": "Save the draft to see what stops approval.",
  "admin.deeds.deed_templates.before_it_can_be_approved": "Before it can be approved",
  "admin.deeds.deed_templates.nothing_stops_approval": "Nothing stops approval.",
  "admin.deeds.deed_templates.approve_this_version": "Approve this version",
  "admin.deeds.deed_templates.retire": "Retire",
  "admin.deeds.deed_templates.move_section_up": "Move section up",
  "admin.deeds.deed_templates.move_section_down": "Move section down",
  "admin.deeds.deed_templates.remove_section": "Remove section",
  "admin.deeds.deed_templates.section_title": "Section title",
  "admin.deeds.deed_templates.staff_only_filled_in_by":
    "Staff only (filled in by staff, never shown to the donor)",
  "admin.deeds.deed_templates.no_blocks_yet": "No blocks yet.",
  "admin.deeds.deed_templates.move_up": "Move up",
  "admin.deeds.deed_templates.move_down": "Move down",
  "admin.deeds.deed_templates.remove": "Remove",
  "admin.deeds.deed_templates.new_block": "New block",
  "admin.deeds.deed_templates.wording": "Wording",
  "admin.deeds.deed_templates.plain_text_merge_fields_like":
    "Plain text. Merge fields like '{{'donor.name'}}' are filled in for each donor.",
  "admin.deeds.deed_templates.merge_field": "Merge field",
  "admin.deeds.deed_templates.insert": "Insert",
  "admin.deeds.deed_templates.label": "Label",
  "admin.deeds.deed_templates.required": "Required",
  "admin.deeds.deed_templates.choices": "Choices",
  "admin.deeds.deed_templates.who_signs": "Who signs",
  "admin.deeds.deed_templates.they_may_type_their_name":
    "They may type their name instead of drawing it",
  "admin.deeds.deed_templates.fills_the_accession_s_field":
    "Fills the accession's field (optional)",
  "admin.deeds.deed_templates.show_only_if_an_earlier":
    "Show only if an earlier choice is answered (optional)",
  "admin.deeds.deed_templates.show_when_the_answer_is":
    "Show when the answer is NOT one of the ticked choices",
  "admin.deeds.deed_templates.new_deed_of_gift": "New deed of gift",
  "admin.deeds.deed_templates.about_you": "About you",
  "admin.deeds.deed_templates.to_approve_or_retire_a_template": "To approve or retire a template",
  "admin.deeds.deed_templates.someone_else_saved_this_template_since":
    "Someone else saved this template since you opened it. Reload it, then make your changes again.",
  "admin.deeds.deed_templates.the_template_can_t_be_saved":
    "The template can't be saved as it is: see what's wrong below.",
  "admin.deeds.deed_templates.donors_are_sent_version_approved_version":
    "donors are sent version {approvedVersion}",
  "admin.deeds.deed_templates.status_version_version_what": "{status} · version {version}{what}",
  "admin.deeds.deed_templates.new_section": "New section",
  "admin.deeds.deed_templates.add_a_section": "Add a section",
  "admin.deeds.deed_templates.section_index": "Section {index}",
  "admin.deeds.deed_templates.blocks_of_name_in_order_drag":
    "Blocks of {name}, in order (drag to reorder)",
  "admin.deeds.deed_templates.drag_item": "Drag {item}",
  "admin.deeds.deed_templates.add_block": "Add block",
  "admin.deeds.deed_templates.type_block_settings": "{type} block settings",
  "admin.deeds.deed_templates.choice_value": "Choice {value}",
  "admin.deeds.deed_templates.remove_choice_value": "Remove choice {value}",
  "admin.deeds.deed_templates.new_choice": "New choice",
  "admin.deeds.deed_templates.add_a_choice": "Add a choice",
  "admin.deeds.deed_templates.none": "None",
  "admin.deeds.deed_templates.always_show": "Always show",
  "admin.deeds.model.heading": "Heading",
  "admin.deeds.model.text": "Text",
  "admin.deeds.model.short_answer": "Short answer",
  "admin.deeds.model.long_answer": "Long answer",
  "admin.deeds.model.name": "Name",
  "admin.deeds.model.email": "Email",
  "admin.deeds.model.phone": "Phone",
  "admin.deeds.model.address": "Address",
  "admin.deeds.model.date": "Date",
  "admin.deeds.model.choose_one": "Choose one",
  "admin.deeds.model.choose_any": "Choose any",
  "admin.deeds.model.agreement_checkbox": "Agreement checkbox",
  "admin.deeds.model.item_list": "Item list",
  "admin.deeds.model.file_or_photo": "File or photo",
  "admin.deeds.model.initials": "Initials",
  "admin.deeds.model.signature": "Signature",
  "admin.deeds.model.page_break": "Page break",
  "admin.deeds.model.organization_s_name": "Organization's name",
  "admin.deeds.model.organization_s_address": "Organization's address",
  "admin.deeds.model.organization_s_email": "Organization's email",
  "admin.deeds.model.organization_s_phone": "Organization's phone",
  "admin.deeds.model.site_s_name": "Site's name",
  "admin.deeds.model.donor_s_name": "Donor's name",
  "admin.deeds.model.donor_s_address": "Donor's address",
  "admin.deeds.model.donor_s_email": "Donor's email",
  "admin.deeds.model.donor_s_phone": "Donor's phone",
  "admin.deeds.model.date_of_the_gift": "Date of the gift",
  "admin.deeds.model.description_of_the_gift": "Description of the gift",
  "admin.deeds.model.accession_number_staff_only_sections":
    "Accession number (staff-only sections)",
  "admin.deeds.model.representative_s_name": "Representative's name",
  "admin.deeds.model.representative_s_title": "Representative's title",
  "admin.deeds.model.today_s_date": "Today's date",
  "admin.deeds.model.donor": "Donor",
  "admin.deeds.model.second_donor": "Second donor",
  "admin.deeds.model.executor_or_administrator": "Executor or administrator",
  "admin.deeds.model.authorized_officer": "Authorized officer",
  "admin.deeds.model.interviewer": "Interviewer",
  "admin.deeds.model.for_the_organization": "For the organization",
  "admin.deeds.model.description": "Description",
  "admin.deeds.model.format": "Format",
  "admin.deeds.model.quantity": "Quantity",
  "admin.deeds.model.condition": "Condition",
  "admin.deeds.model.notes": "Notes",
  "admin.deeds.model.what_was_given": "What was given",
  "admin.deeds.model.access_restriction": "Access restriction",
  "admin.deeds.model.closed_until": "Closed until",
  "admin.deeds.model.rights": "Rights",
  "admin.deeds.model.items_not_kept": "Items not kept",
  "admin.deeds.model.draft": "Draft",
  "admin.deeds.model.approved": "Approved",
  "admin.deeds.model.retired": "Retired",
  "admin.deeds.model.new_heading": "New heading",
  "admin.deeds.model.new_wording": "New wording.",
  "admin.deeds.model.first_choice": "First choice",
  "admin.deeds.model.second_choice": "Second choice",
  "admin.deeds.model.section_next": "Section {next}",
  "admin.deeds.model.block_next": "block {next}",
  "admin.events.record_events.add_an_event": "Add an event",
  "admin.events.record_events.what_happened": "What happened",
  "admin.events.record_events.name_for_it": "Name for it",
  "admin.events.record_events.for_example_pest_inspection": 'For example "Pest inspection".',
  "admin.events.record_events.day_it_happened": "Day it happened",
  "admin.events.record_events.yyyy_mm_dd_not_after": "YYYY-MM-DD, not after today.",
  "admin.events.record_events.who_did_it_in_words": "Who did it (in words)",
  "admin.events.record_events.or_find_a_person_or":
    "Or find a person or organization in the catalog below.",
  "admin.events.record_events.find_who_did_it_in": "Find who did it in the catalog",
  "admin.events.record_events.change": "Change",
  "admin.events.record_events.outcome": "Outcome",
  "admin.events.record_events.one_line_for_example_moved":
    "One line, for example “Moved to 3 acid-free boxes”.",
  "admin.events.record_events.note": "Note",
  "admin.events.record_events.puts_right_an_earlier_event": "Puts right an earlier event",
  "admin.events.record_events.events_are_never_changed_to":
    "Events are never changed. To put one right, add the right event here and name the one it corrects.",
  "admin.events.record_events.add_the_event": "Add the event",
  "admin.events.record_events.cancel": "Cancel",
  "admin.events.record_events.events": "Events",
  "admin.events.record_events.what_was_done_to_it":
    "What was done to it and when: processing, rehousing, digitizing, conservation and more. Staff only.",
  "admin.events.record_events.no_events_recorded_yet": "No events recorded yet.",
  "admin.events.record_events.by_you": " by you",
  "admin.events.record_events.event_added": "Event added.",
  "admin.events.record_events.processed": "Processed",
  "admin.events.record_events.rehoused": "Rehoused",
  "admin.events.record_events.digitized": "Digitized",
  "admin.events.record_events.conserved": "Conserved",
  "admin.events.record_events.appraised": "Appraised",
  "admin.events.record_events.restrictions_reviewed": "Restrictions reviewed",
  "admin.events.record_events.cataloged": "Cataloged",
  "admin.events.record_events.other_name_it": "Other (name it)",
  "admin.events.record_events.other": "Other",
  "admin.events.record_events.choose": "Choose",
  "admin.events.record_events.who_did_it_name": "Who did it: {name}",
  "admin.events.record_events.no_a_new_event": "No, a new event",
  "admin.events.record_events.a_person_or_organization": "A person or organization",
  "admin.events.record_events.by": "by",
  "admin.events.record_events.by_by": "by {by}",
  "admin.events.record_events.put_right_by_a_later_event": "(put right by a later event)",
  "admin.events.record_events.puts_right_target_on": "Puts right: {target}, {on}",
  "admin.events.record_events.written_down_recorded_at_what": "Written down {recordedAt}{what}",
  "admin.exhibitions.exhibitions.exhibitions": "Exhibitions",
  "admin.exhibitions.exhibitions.also_shown_elsewhere": "Also shown elsewhere",
  "admin.exhibitions.exhibitions.exhibitions_in_the_building_and":
    "Exhibitions in the building and at other venues, with the objects shown, where each stood and when. Each object's record lists the exhibitions it was in.",
  "admin.exhibitions.exhibitions.loading_exhibitions": "Loading exhibitions…",
  "admin.exhibitions.exhibitions.no_exhibitions_yet": "No exhibitions yet.",
  "admin.exhibitions.exhibitions.exhibitions_newest_first": "Exhibitions, newest first",
  "admin.exhibitions.exhibitions.title": "Title",
  "admin.exhibitions.exhibitions.type": "Type",
  "admin.exhibitions.exhibitions.status": "Status",
  "admin.exhibitions.exhibitions.dates": "Dates",
  "admin.exhibitions.exhibitions.objects": "Objects",
  "admin.exhibitions.exhibitions.exhibition_history": "Exhibition history",
  "admin.exhibitions.exhibitions.no_dates_yet": "No dates yet",
  "admin.exhibitions.exhibitions.opens_on_to_closes_on": "{opensOn} to {closesOn}",
  "admin.exhibitions.exhibitions.n_objects": "{count, plural, one {# object} other {# objects}}",
  "admin.exhibitions.exhibitions.new_exhibition": "New exhibition",
  "admin.exhibitions.exhibitions.the_exhibitions_couldn_t_be_loaded":
    "The exhibitions couldn't be loaded. {problem}",
  "admin.exhibitions.exhibition_screen.new_exhibition": "New exhibition",
  "admin.exhibitions.exhibition_screen.an_exhibition_in_the_building":
    "An exhibition in the building or at another venue, and the objects it shows.",
  "admin.exhibitions.exhibition_screen.back_to_exhibitions": "Back to exhibitions",
  "admin.exhibitions.exhibition_screen.also_shown_at_the_same": "Also shown at the same time in:",
  "admin.exhibitions.exhibition_screen.exhibition_number": "Exhibition number",
  "admin.exhibitions.exhibition_screen.title": "Title",
  "admin.exhibitions.exhibition_screen.type": "Type",
  "admin.exhibitions.exhibition_screen.status": "Status",
  "admin.exhibitions.exhibition_screen.venue": "Venue",
  "admin.exhibitions.exhibition_screen.leave_empty_for_your_own":
    "Leave empty for your own building.",
  "admin.exhibitions.exhibition_screen.gallery": "Gallery",
  "admin.exhibitions.exhibition_screen.opens_yyyy_mm_dd": "Opens (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.closes_yyyy_mm_dd": "Closes (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.online_exhibit": "Online exhibit",
  "admin.exhibitions.exhibition_screen.a_page_on_your_sites":
    "A page on your sites (/exhibits/railroads) or a web address.",
  "admin.exhibitions.exhibition_screen.notes": "Notes",
  "admin.exhibitions.exhibition_screen.where_the_objects_go_when":
    "Where the objects go when installed",
  "admin.exhibitions.exhibition_screen.curators": "Curators",
  "admin.exhibitions.exhibition_screen.none_listed": "None listed.",
  "admin.exhibitions.exhibition_screen.find_a_curator_in_the": "Find a curator in the catalog",
  "admin.exhibitions.exhibition_screen.objects_shown": "Objects shown",
  "admin.exhibitions.exhibition_screen.none_yet": "None yet.",
  "admin.exhibitions.exhibition_screen.find_an_object_in_the": "Find an object in the catalog",
  "admin.exhibitions.exhibition_screen.saving": "Saving…",
  "admin.exhibitions.exhibition_screen.make_the_exhibition": "Make the exhibition",
  "admin.exhibitions.exhibition_screen.save": "Save",
  "admin.exhibitions.exhibition_screen.install_move_the_objects_there":
    "Install: move the objects there",
  "admin.exhibitions.exhibition_screen.close_move_the_objects_back": "Close: move the objects back",
  "admin.exhibitions.exhibition_screen.exhibition_not_found": "Exhibition not found",
  "admin.exhibitions.exhibition_screen.there_is_no_such_exhibition":
    "There is no such exhibition, or it names a record you can't open.",
  "admin.exhibitions.exhibition_screen.loading": "Loading…",
  "admin.exhibitions.exhibition_screen.section": "Section",
  "admin.exhibitions.exhibition_screen.case_or_wall": "Case or wall",
  "admin.exhibitions.exhibition_screen.position": "Position",
  "admin.exhibitions.exhibition_screen.on_display_from_yyyy_mm_dd": "On display from (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.on_display_until_yyyy_mm_dd":
    "On display until (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.note": "Note",
  "admin.exhibitions.exhibition_screen.installed": "Installed",
  "admin.exhibitions.exhibition_screen.closed": "Closed",
  "admin.exhibitions.exhibition_screen.objects_moved":
    "{count, plural, one {object moved} other {objects moved}}",
  "admin.exhibitions.exhibition_screen.left_where_they_were_left_out":
    "left where they were: {leftOut}",
  "admin.exhibitions.exhibition_screen.nothing_moved_problem": "Nothing moved. {problem}",
  "admin.exhibitions.exhibition_screen.saved": "Saved.",
  "admin.exhibitions.exhibition_screen.someone_else_saved_this_exhibition_since":
    "Someone else saved this exhibition since you opened it. Reload it to see their changes.",
  "admin.exhibitions.exhibition_screen.not_saved_problem": "Not saved. {problem}",
  "admin.exhibitions.exhibition_screen.number_version_version": "{number} · version {version}",
  "admin.exhibitions.exhibition_screen.record_id_in_title_number":
    "{recordId} in {title} ({number})",
  "admin.exhibitions.exhibition_screen.not_chosen_yet": "Not chosen yet",
  "admin.exhibitions.exhibition_screen.remove_id": "Remove {id}",
  "admin.exhibitions.exhibition_screen.add": "Add",
  "admin.exhibitions.exhibition_screen.take_record_id_off_the_exhibition":
    "Take {recordId} off the exhibition",
  "admin.exhibitions.queries.permanent": "Permanent",
  "admin.exhibitions.queries.temporary": "Temporary",
  "admin.exhibitions.queries.travelling": "Travelling",
  "admin.exhibitions.queries.planned": "Planned",
  "admin.exhibitions.queries.installed": "Installed",
  "admin.exhibitions.queries.closed": "Closed",
  "admin.exhibitions.queries.cancelled": "Cancelled",
  "admin.frame.frame.oculus": "Oculus",
  "admin.frame.frame.you_are_still_signed_in_problem": "You are still signed in: {problem}",
  "admin.frame.frame.you_are_signed_out": "You are signed out.",
  "admin.frame.frame.you_weren_t_signed_in_anywhere": "You weren't signed in anywhere else.",
  "admin.frame.frame.signed_out_of_n_other_sessions":
    "Signed out of {ended, plural, one {# other session} other {# other sessions}}. This one stays signed in.",
  "admin.frame.frame.account_display_name": "Account: {displayName}",
  "admin.frame.home.choose_a_site": "Choose a site",
  "admin.frame.home.each_site_keeps_its_own":
    "Each site keeps its own items. Choose the one to work in; you can change it at any time from the menu under “Oculus”.",
  "admin.frame.home.you_don_t_have_a":
    "You don't have a role on any site yet. Ask a system manager to give you one.",
  "admin.frame.home.your_sites": "Your sites",
  "admin.frame.not_found.there_s_no_page_here": "There's no page here",
  "admin.frame.not_found.check_the_address_or_choose":
    "Check the address, or choose a page from the menu.",
  "admin.frame.not_found.system_settings_sites": "System settings › Sites",
  "admin.frame.not_found.segment_isn_t_any_site_s":
    "{segment}/ isn't any site's public address, so it reached the admin instead.",
  "admin.frame.not_found.its_public_pages_are_at_address": "its public pages are at {address}",
  "admin.frame.not_found.give_a_site_its_public_address":
    "Give a site its public address under {link}.",
  "admin.frame.site_home.site_not_available": "Site not available",
  "admin.frame.site_home.that_site_isn_t_one":
    "That site isn't one you can open. Choose one of yours from the menu.",
  "admin.frame.site_home.unit_not_found": "Unit not found",
  "admin.frame.site_home.there_is_no_such_archival": "There is no such archival unit on this site.",
  "admin.frame.site_home.back_to_collections": "Back to collections",
  "admin.frame.site_home.set_not_found": "Set not found",
  "admin.frame.site_home.there_is_no_such_set": "There is no such set.",
  "admin.frame.site_home.back_to_sets": "Back to sets",
  "admin.frame.site_home.authority_not_found": "Authority not found",
  "admin.frame.site_home.there_is_no_such_authority": "There is no such authority on this site.",
  "admin.frame.site_home.back_to_authorities": "Back to authorities",
  "admin.frame.site_home.record_not_found": "Record not found",
  "admin.frame.site_home.there_is_no_such_record":
    "There is no such record, or it isn't one you can open.",
  "admin.frame.site_home.back_to_item_records": "Back to item records",
  "admin.frame.site_home.shared_item_not_found": "Shared item not found",
  "admin.frame.site_home.there_is_no_such_shared":
    "There is no such shared item, or it isn't shared with this site any more.",
  "admin.frame.site_home.back_to_shared_items": "Back to shared items",
  "admin.frame.site_home.this_site_belongs_to_organization_name":
    "This site belongs to {organizationName}. Oculus keeps each organization's records apart, so you work in one at a time.",
  "admin.frame.site_home.work_in_organization_name": "Work in {organizationName}",
  "admin.frame.site_lock.enter_the_site_s_password":
    "Enter the site's password to work in it. Your system manager can tell you what it is. You stay unlocked until you sign out or the password changes.",
  "admin.frame.site_lock.the_password_was_set_or":
    "The password was set or changed while you were working here. What you had open is kept, with anything you typed, and comes back when you enter the password.",
  "admin.frame.site_lock.site_password": "Site password",
  "admin.frame.site_lock.open_site": "Open site",
  "admin.frame.site_lock.that_isn_t_this_site_s": "That isn't this site's password.",
  "admin.frame.site_lock.this_site_isn_t_there_for": "This site isn't there for you any more.",
  "admin.frame.site_lock.this_site_has_no_password_any":
    "This site has no password any more. Opening it…",
  "admin.frame.site_lock.the_site_s_password_changed_just":
    "The site's password changed just now. Ask for the new one and try again.",
  "admin.frame.site_lock.this_site_s_password_has_to":
    "This site's password has to be set again before anyone can enter it. Ask your system manager to set it in Settings.",
  "admin.frame.site_lock.site_name_has_a_password": "{siteName} has a password",
  "admin.frame.site_selector.choose_a_site": "Choose a site",
  "admin.frame.site_selector.site": "Site",
  "admin.frame.update_notice.close_this_notice": "Close this notice",
  "admin.frame.update_notice.it_changes_the_database_it":
    "It changes the database. It has been downloaded and checked, and is ready to install with npm run release -- install on the server.",
  "admin.frame.update_notice.it_changes_the_database_so":
    "It changes the database, so it is never installed automatically: after it is downloaded and checked, install it with npm run release -- install on the server.",
  "admin.frame.update_notice.it_doesn_t_change_the":
    "It doesn't change the database. It has been downloaded and checked, and can be installed from the Updates tab.",
  "admin.frame.update_notice.it_doesn_t_change_the_2":
    "It doesn't change the database, so it can be installed from the Updates tab.",
  "admin.frame.update_notice.hide_this_notice": "Hide this notice",
  "admin.frame.update_notice.getting_the_new_version_ready": "getting the new version ready",
  "admin.frame.update_notice.backing_up_the_database": "backing up the database",
  "admin.frame.update_notice.applying_the_database_changes": "applying the database changes",
  "admin.frame.update_notice.giving_the_site_s_database_user":
    "giving the site's database user its rights",
  "admin.frame.update_notice.copying_the_admin_s_files_into":
    "copying the admin's files into place",
  "admin.frame.update_notice.switching_to_the_new_version": "switching to the new version",
  "admin.frame.update_notice.commit_commit": "commit {commit}",
  "admin.frame.update_notice.version_version": "version {version}",
  "admin.frame.update_notice.oculus_was_updated_to_what": "Oculus was updated to {what}.",
  "admin.frame.update_notice.the_update_to_what_didn_t": "The update to {what} didn't finish.",
  "admin.frame.update_notice.it_finished_at": "It finished {at}.",
  "admin.frame.update_notice.updating": "updating",
  "admin.frame.update_notice.the_database_was_backed_up_first":
    "The database was backed up first, in {backup}.",
  "admin.frame.update_notice.it_stopped_at_while_step_so":
    "It stopped {at} while {step}, so the site stays on its version.{what}",
  "admin.frame.update_notice.what_only_system_managers_see_this":
    "{what} Only system managers see this.",
  "admin.frame.update_notice.oculus_version_is_available": "Oculus {version} is available.",
  "admin.frame.update_notice.published_published_at": "published {publishedAt}",
  "admin.frame.update_notice.built_built_at_what_only_system":
    "Built {builtAt}{what}. Only system managers see this.",
  "admin.frame.update_notice.an_automatic_update_to_this_version":
    "An automatic update to this version failed{what}",
  "admin.frame.view_public_site.ask_a_system_manager_to":
    "Ask a system manager to give it one under System settings › Sites.",
  "admin.frame.view_public_site.system_settings_sites": "System settings › Sites",
  "admin.frame.view_public_site.view_public_site": "View public site",
  "admin.frame.view_public_site.this_site_has_no_public_address":
    "This site has no public address yet",
  "admin.frame.view_public_site.a_system_manager_gives_it_one":
    "A system manager gives it one under System settings › Sites, or in the server's settings.",
  "admin.frame.view_public_site.name_visitors_can_t_see_its":
    "{name} Visitors can't see its pages until it has one.",
  "admin.frame.view_public_site.give_it_one_under_link": "Give it one under {link}.",
  "admin.frame.view_public_site.view_public_site_of_site_name": "View public site of {siteName}",
  "admin.frame.view_public_site.label_opens_in_a_new_tab": "{label} (opens in a new tab)",
  "admin.frame.view_public_site.opens_in_a_new_tab": "(opens in a new tab)",
  "admin.icons.icon_picker.no_icon_chosen_the_name": "No icon chosen: the name decides.",
  "admin.icons.icon_picker.use_the_default": "Use the default",
  "admin.icons.icon_picker.search_icons": "Search icons",
  "admin.icons.icon_picker.category": "Category",
  "admin.icons.icon_picker.no_icon_matches": "No icon matches.",
  "admin.icons.icon_picker.icons": "Icons",
  "admin.icons.icon_picker.icon_props": "Icon: {props}",
  "admin.icons.icon_picker.all_categories": "All categories",
  "admin.icons.icon_picker.showing_shown_of_shown_number_search":
    "Showing {SHOWN} of {shown, number}: search or choose a category to narrow it.",
  "admin.idle.idle_guard.are_you_still_there": "Are you still there?",
  "admin.idle.idle_guard.you_have_changes_that_aren":
    "You have changes that aren't saved. They will be lost when you are signed out.",
  "admin.idle.idle_guard.stay_signed_in": "Stay signed in",
  "admin.idle.idle_guard.n_seconds": "{n, plural, one {# second} other {# seconds}}",
  "admin.idle.idle_guard.n_minutes": "{minutes, plural, one {a minute} other {# minutes}}",
  "admin.idle.idle_guard.changes_that_weren_t_saved_were": "Changes that weren't saved were lost.",
  "admin.idle.idle_guard.you_were_signed_out_because_oculus":
    "You were signed out because Oculus wasn't used for {span}.{lost}",
  "admin.idle.idle_guard.oculus_wasn_t_used_for_span":
    "Oculus wasn't used for {span}, so this screen was cleared. Sign in to go on.{lost}",
  "admin.idle.idle_guard.you_signed_out_in_another_tab": "You signed out in another tab.{lost}",
  "admin.idle.idle_guard.your_sign_in_has_ended_sign":
    "Your sign-in has ended. Sign in again.{lost}",
  "admin.idle.idle_guard.you_ll_be_signed_out_in": "You'll be signed out in {n}.",
  "admin.idle.idle_guard.you_ll_be_signed_out_in_2":
    "You'll be signed out in {left}, because Oculus hasn't been used for a while.",
  "admin.loans.loan_nav.loans": "Loans",
  "admin.loans.loan_nav.loan_book": "Loan book",
  "admin.loans.loan_nav.overdue": "Overdue",
  "admin.loans.loan_nav.unexplained_moves": "Unexplained moves",
  "admin.loans.loans.loan_screens": "Loan screens",
  "admin.loans.loans.loan_book": "Loan book",
  "admin.loans.loans.overdue": "Overdue",
  "admin.loans.loans.unexplained_moves": "Unexplained moves",
  "admin.loans.loans.loans": "Loans",
  "admin.loans.loans.objects_borrowed_from_others_and":
    "Objects borrowed from others and lent to others. A loan is over when every item on it is settled.",
  "admin.loans.loans.filter_loans": "Filter loans",
  "admin.loans.loans.number_or_purpose": "Number or purpose",
  "admin.loans.loans.where_it_stands": "Where it stands",
  "admin.loans.loans.loading": "Loading…",
  "admin.loans.loans.no_loans_yet": "No loans yet.",
  "admin.loans.loans.no_loans_match_these_filters": "No loans match these filters.",
  "admin.loans.loans.loans_by_number": "Loans, by number",
  "admin.loans.loans.loan": "Loan",
  "admin.loans.loans.direction": "Direction",
  "admin.loans.loans.period": "Period",
  "admin.loans.loans.items": "Items",
  "admin.loans.loans.restricted_view": "Restricted view",
  "admin.loans.loans.a_record_you_can_t": "A record you can't open",
  "admin.loans.loans.an_item_moved_after_its":
    "An item moved after its end move was linked, in a move no loan explains.",
  "admin.loans.loans.overdue_loans": "Overdue loans",
  "admin.loans.loans.agreed_loans_past_their_end":
    "Agreed loans past their end date with something not settled, and the moves no loan explains, which may be why.",
  "admin.loans.loans.nothing_is_overdue": "Nothing is overdue.",
  "admin.loans.loans.overdue_loans_and_what_is": "Overdue loans and what is still owed on each",
  "admin.loans.loans.due": "Due",
  "admin.loans.loans.not_settled": "Not settled",
  "admin.loans.loans.moves_no_loan_explains": "Moves no loan explains",
  "admin.loans.loans.every_departure_arrival_and_loan":
    "Every departure, arrival and loan out has a loan.",
  "admin.loans.loans.arrivals_departures_and_loans_out":
    "Arrivals, departures and loans out that no loan accounts for. Link each to its loan, or log the loan it belongs to.",
  "admin.loans.loans.none": "None.",
  "admin.loans.loans.record": "Record",
  "admin.loans.loans.what_happened": "What happened",
  "admin.loans.loans.on": "On",
  "admin.loans.loans.you_can_t_see_loans_you":
    "You can't see loans: you need to view records on a site.",
  "admin.loans.loans.any": "Any",
  "admin.loans.loans.begin_on_to_end_on": "{beginOn} to {endOn}",
  "admin.loans.loans.n_items": "{items, plural, one {# item} other {# items}}",
  "admin.loans.loans.unsettled_number_not_settled": "{unsettled, number} not settled",
  "admin.loans.loans.was_due_end_on": "was due {endOn}",
  "admin.loans.loans.n_problems_with_its_links_open":
    "{problems, plural, one {# problem} other {# problems}} with its links: open it to see",
  "admin.loans.loans.n_moves_see_unexplained_moves":
    "{count, plural, one {# move} other {# moves}}: see Unexplained moves.",
  "admin.loans.loans.borrowed_records_that_left": "Borrowed records that left",
  "admin.loans.loans.sent_back_to_a_lender_with":
    "Sent back to a lender with no loan in naming the move.",
  "admin.loans.loans.records_sent_out_with_no_loan": "Records sent out with no loan",
  "admin.loans.loans.a_loan_out_move_that_no": "A loan out move that no loan out names.",
  "admin.loans.loans.borrowed_records_that_arrived": "Borrowed records that arrived",
  "admin.loans.loans.brought_into_our_care_in_a":
    "Brought into our care in a move no loan in names.",
  "admin.loans.loan_screen.loading": "Loading…",
  "admin.loans.loan_screen.loan": "Loan",
  "admin.loans.loan_screen.there_is_no_such_loan":
    "There is no such loan, or it is one you can't see.",
  "admin.loans.loan_screen.back_to_the_loan_book": "Back to the loan book",
  "admin.loans.loan_screen.items": "Items",
  "admin.loans.loan_screen.items_on_this_loan_and": "Items on this loan and how each stands",
  "admin.loans.loan_screen.record": "Record",
  "admin.loans.loan_screen.lender_number": "Lender's number {number}",
  "admin.loans.loan_screen.where_it_stands": "Where it stands",
  "admin.loans.loan_screen.moves": "Moves",
  "admin.loans.loan_screen.action": "Action",
  "admin.loans.loan_screen.it_moved_again_after_its":
    "It moved again after its end move was linked, in a move no loan explains.",
  "admin.loans.loan_screen.its_due_date_in_the":
    "Its due date in the move log differs from the loan's end date.",
  "admin.loans.loan_screen.none_yet": "None yet",
  "admin.loans.loan_screen.continues": "Carried on from loan {number}",
  "admin.loans.loan_screen.continues_unseen": "Carried on from an earlier loan",
  "admin.loans.loan_screen.continued": "Continued by loan {number}",
  "admin.loans.loan_screen.cancel": "Cancel",
  "admin.loans.loan_screen.history": "History",
  "admin.loans.loan_screen.show_history": "Show history",
  "admin.loans.loan_screen.saved_versions_oldest_first": "Saved versions, oldest first",
  "admin.loans.loan_screen.a_record_you_can_t_open": "A record you can't open",
  "admin.loans.loan_screen.period": "Period",
  "admin.loans.loan_screen.begin_on_to_end_on": "{beginOn} to {endOn}",
  "admin.loans.loan_screen.agreement": "Agreement",
  "admin.loans.loan_screen.status_since_status_on": "{status}, since {statusOn}",
  "admin.loans.loan_screen.purpose": "Purpose",
  "admin.loans.loan_screen.lender": "Lender",
  "admin.loans.loan_screen.borrower": "Borrower",
  "admin.loans.loan_screen.valued_at": "Valued at",
  "admin.loans.loan_screen.insurance": "Insurance",
  "admin.loans.loan_screen.terms": "Terms",
  "admin.loans.loan_screen.authorised_by": "Authorised by",
  "admin.loans.loan_screen.note": "Note",
  "admin.loans.loan_screen.due_back_due_back": "due back {dueBack}",
  "admin.loans.loan_screen.out_with_the_borrower_what": "Out with the borrower{what}",
  "admin.loans.loan_screen.here_borrowed": "Here, borrowed",
  "admin.loans.loan_screen.not_sent_yet": "Not sent yet",
  "admin.loans.loan_screen.not_arrived_yet": "Not arrived yet",
  "admin.loans.loan_screen.someone_saved_this_loan_since_you":
    "Someone saved this loan since you opened it. Reload it and try again.",
  "admin.loans.loan_screen.loan_number": "Loan {number}",
  "admin.loans.loan_screen.this_loan_no_longer_fits_the":
    "This loan no longer fits the move log ({problems, plural, one {# problem} other {# problems}}): {problem}",
  "admin.loans.loan_screen.its_last_condition_check_says_it":
    "its last condition check says it can't travel",
  "admin.loans.loan_screen.its_last_condition_check_is_out":
    "its last condition check is out of date",
  "admin.loans.loan_screen.it_has_no_condition_check": "it has no condition check",
  "admin.loans.loan_screen.never_sent": "never sent",
  "admin.loans.loan_screen.never_received": "never received",
  "admin.loans.loan_screen.then_moved_on": "then {movedOn}",
  "admin.loans.loan_screen.yes_mark_name_as_never": "Yes, mark {name} as {never}",
  "admin.loans.loan_screen.mark_name_as_never": "Mark {name} as {never}",
  "admin.loans.loan_screen.version_version_status_saved_saved_at":
    "Version {version}: {status}, saved {savedAt}",
  "admin.loans.due.title": "Due back soon",
  "admin.loans.due.lead":
    "Agreed loans with something still owed that end in the days you choose, or have already ended.",
  "admin.loans.due.within": "Ending in the next",
  "admin.loans.due.none_sent": "No reminder was sent.",
  "admin.loans.due.sent":
    "{loans, plural, one {# loan} other {# loans}} reminded: {people, plural, one {# email is} other {# emails are}} on the way to staff.",
  "admin.loans.due.left_out": "Left out",
  "admin.loans.due.empty": "Nothing is due back in that time.",
  "admin.loans.due.caption": "Loans due back, soonest first",
  "admin.loans.due.remind_column": "Remind",
  "admin.loans.due.owed": "Still owed",
  "admin.loans.due.reminded": "Last reminder",
  "admin.loans.due.overdue": "Overdue",
  "admin.loans.due.never": "None yet",
  "admin.loans.due.remind_title": "Remind staff",
  "admin.loans.due.remind_lead":
    "Emails everyone who may change the loans you tick, with each loan's number, its end day and how many items are owed. Nothing goes to the borrower or lender. A loan is reminded at most once a week.",
  "admin.loans.due.note": "A note to add (optional)",
  "admin.loans.due.send":
    "{count, plural, =0 {Send reminders} one {Send a reminder for # loan} other {Send reminders for # loans}}",
  "admin.loans.due.no_mail":
    "Oculus can't send reminders until email is set up in System settings.",
  "admin.loans.assess.title": "Venue and assessment",
  "admin.loans.assess.none": "The request hasn't been assessed yet.",
  "admin.loans.assess.start": "Assess the request",
  "admin.loans.assess.change": "Change the assessment",
  "admin.loans.assess.save": "Save the assessment",
  "admin.loans.assess.venue_place": "Where it will be shown",
  "admin.loans.assess.find_place": "Find the venue among your places",
  "admin.loans.assess.take_off": "Take it off",
  "admin.loans.assess.borrower": "About the borrower",
  "admin.loans.assess.borrower_help": "Who they are, and how earlier loans to them went.",
  "admin.loans.assess.venue": "About the venue",
  "admin.loans.assess.venue_help": "The building, the room and who can reach the item.",
  "admin.loans.assess.facilities": "Its facilities",
  "admin.loans.assess.facilities_help":
    "Temperature and damp, light, cases, locks, alarms and fire protection.",
  "admin.loans.assess.by": "Assessed by",
  "admin.loans.assess.on": "Assessed on",
  "admin.loans.assess.unseen": "A record you can't open",
  "admin.loans.steps.title": "Next steps",
  "admin.loans.steps.stale":
    "Someone saved this loan since you opened it. Reload it and try again.",
  "admin.loans.steps.agreement": "Print the loan agreement",
  "admin.loans.steps.send": "Send the items out",
  "admin.loans.steps.receive": "Record the items arriving",
  "admin.loans.steps.intake": "See intake {number}",
  "admin.loans.steps.back": "Record items going back",
  "admin.loans.steps.receipt": "Print the receipt",
  "admin.loans.steps.signed": "Record the signed agreement",
  "admin.loans.steps.signed_on": "Signed on",
  "admin.loans.steps.authorised_by": "Authorised by",
  "admin.loans.steps.authorised_help": "Who approved this loan for your organization.",
  "admin.loans.steps.save_signed": "Mark the loan as agreed",
  "admin.loans.steps.close_lead":
    "Every item is settled. Close the loan once its conditions are met.",
  "admin.loans.steps.close": "Close the loan",
  "admin.loans.item.move_send": "Send out {name}",
  "admin.loans.item.move_receive": "Record {name} arriving",
  "admin.loans.item.move_return": "Record {name} going back",
  "admin.loans.item.keep": "Keep {name} for good",
  "admin.loans.item.keep_legend": "Keep {name} for good",
  "admin.loans.item.keep_none":
    "No accession lists this item yet. Log the accession it was given or bought in, listing it, then come back here.",
  "admin.loans.item.keep_log": "Go to Accessions",
  "admin.loans.item.keep_by": "Which accession is it kept by?",
  "admin.loans.item.keep_help":
    "Only accessions that list this item are shown. It is then settled on this loan and no longer due back.",
  "admin.loans.item.keep_choice": "{number}, received {day}",
  "admin.loans.item.keep_save": "Mark {name} as kept",
  "admin.loans.said.extended": "Saved: this loan now ends {day}.",
  "admin.loans.said.renewed": "Saved: this loan carries on from loan {number}.",
  "admin.loans.said.kept": "Saved: {name} is kept for good.",
  "admin.loans.said.never_out": "Saved: {name} is marked as never sent.",
  "admin.loans.said.never_in": "Saved: {name} is marked as never received.",
  "admin.loans.said.agreed": "Saved: this loan is agreed.",
  "admin.loans.said.closed": "Saved: this loan is closed.",
  "admin.loans.extend.title": "Extend this loan",
  "admin.loans.extend.lead":
    "Gives this loan a later end date. Every item still away is due back on it, in the move log too.",
  "admin.loans.extend.ends": "The loan now ends",
  "admin.loans.extend.note": "Why, and who asked",
  "admin.loans.extend.note_help": "Kept with each item's move.",
  "admin.loans.extend.save": "Extend the loan",
  "admin.loans.renew.title": "Renew this loan",
  "admin.loans.renew.lead_out":
    "Makes a new agreed loan to the same borrower that continues this one. The items you tick stay with them, due back on the new end date, and are settled here.",
  "admin.loans.renew.lead_in":
    "Makes a new agreed loan from the same lender that continues this one. The items you tick go on to it and are settled here.",
  "admin.loans.renew.items": "Which items are renewed?",
  "admin.loans.renew.number": "The new loan's number",
  "admin.loans.renew.number_help_out": "This loan is {number}. No two loans out share a number.",
  "admin.loans.renew.number_help_in": "This loan is {number}. No two loans in share a number.",
  "admin.loans.renew.begins": "The new loan begins",
  "admin.loans.renew.ends": "The new loan ends",
  "admin.loans.renew.agreed_on": "Agreed on",
  "admin.loans.renew.amount": "Valued at",
  "admin.loans.renew.currency": "Currency",
  "admin.loans.renew.insurance": "Insurance",
  "admin.loans.renew.terms": "Terms",
  "admin.loans.renew.save": "Renew the loan",
  "admin.loans.papers.not_permitted":
    "Only people who may edit every record on this loan can see this, because it names the borrower or lender.",
  "admin.loans.papers.back_to_loan": "Back to the loan",
  "admin.loans.papers.signed_for": "Signed for {name}: ______________________   Date: ____________",
  "admin.loans.papers.agreement": "Loan agreement",
  "admin.loans.papers.agreement_out": "Loan agreement: objects lent",
  "admin.loans.papers.agreement_in": "Loan agreement: objects borrowed",
  "admin.loans.papers.print_agreement": "Print the agreement",
  "admin.loans.papers.uses_starter":
    "This uses the starter wording. Have it checked before anyone signs it.",
  "admin.loans.papers.uses_own": "This uses version {version} of your own wording.",
  "admin.loans.papers.see_wording": "See the wording",
  "admin.loans.papers.sheet_meta": "{name}, loan {number}",
  "admin.loans.papers.receipt_meta": "{name}, loan {number}. {who}: {other}. Due back {day}.",
  "admin.loans.papers.borrower": "Borrower",
  "admin.loans.papers.lender": "Lender",
  "admin.loans.papers.version": "Version {version}, saved by {name} on {day}",
  "admin.loans.papers.items_lent": "The items on this loan",
  "admin.loans.papers.number": "Number",
  "admin.loans.papers.item": "Item",
  "admin.loans.papers.lender_number": "Lender's number",
  "admin.loans.papers.receipt": "Loan receipt",
  "admin.loans.papers.receipt_out": "Receipt for objects on loan",
  "admin.loans.papers.receipt_in": "Receipt for objects borrowed",
  "admin.loans.papers.print_receipt": "Print the receipt",
  "admin.loans.papers.checks_unread":
    "Some condition checks couldn't be read, so their boxes are empty.",
  "admin.loans.papers.nothing_moved": "Nothing on this loan has moved yet.",
  "admin.loans.papers.items_moved": "What moved, and its condition",
  "admin.loans.papers.left": "Left on",
  "admin.loans.papers.earlier_loan": "On an earlier loan",
  "admin.loans.papers.arrived": "Arrived on",
  "admin.loans.papers.condition_then": "Condition then",
  "admin.loans.papers.went_back": "Went back on",
  "admin.loans.papers.condition_back": "Condition on return",
  "admin.loans.papers.wording": "Loan agreement wording",
  "admin.loans.papers.wording_lead":
    "What {name} asks borrowers and lenders to sign. Every loan's agreement is filled in from it.",
  "admin.loans.papers.wording_out": "Loans out",
  "admin.loans.papers.wording_in": "Loans in",
  "admin.loans.papers.starter_in_use": "The starter wording is in use.",
  "admin.loans.papers.wording_saved": "Saved.",
  "admin.loans.papers.wording_label": "{title}: wording",
  "admin.loans.papers.save_wording": "Save the wording for {title}",
  "admin.loans.papers.not_legal_advice":
    "The starter wording is a place to begin, not legal advice. Have your own adviser read it before you use it.",
  "admin.loans.papers.may_not_change":
    "You can read the wording. Changing it takes a role that may publish records.",
  "admin.loans.papers.blanks": "Blanks you can use",
  "admin.loans.model.requested": "Requested",
  "admin.loans.model.agreed_nothing_moved_yet": "Agreed, nothing moved yet",
  "admin.loans.model.on_loan": "On loan",
  "admin.loans.model.partly_returned_something_is_still_owed":
    "Partly returned: something is still owed",
  "admin.loans.model.returned": "Returned",
  "admin.loans.model.kept_for_good": "Kept for good",
  "admin.loans.model.renewed": "Renewed",
  "admin.loans.model.declined": "Declined",
  "admin.loans.model.cancelled": "Cancelled",
  "admin.loans.model.closed": "Closed",
  "admin.loans.model.needs_checking": "Needs checking",
  "admin.loans.model.back_home": "Back home",
  "admin.loans.model.gone_back_to_the_lender": "Gone back to the lender",
  "admin.loans.model.marked_as_never_sent": "Marked as never sent",
  "admin.loans.model.marked_as_never_received": "Marked as never received",
  "admin.loans.model.kept_by_an_accession": "Kept by an accession",
  "admin.loans.model.continued_by_a_later_loan": "Continued by a later loan",
  "admin.loans.model.sent_out_on_loan": "Sent out on loan",
  "admin.loans.model.arrived": "Arrived",
  "admin.loans.model.sent_back_to_the_lender": "Sent back to the lender",
  "admin.loans.model.loan_in_borrowed": "Loan in (borrowed)",
  "admin.loans.model.loan_out_lent": "Loan out (lent)",
  "admin.loans.model.who_lent_or_borrowed_the_valuation":
    "Who lent or borrowed, the valuation, the insurance, the terms and the notes are only shown to people who may edit every record on this loan.",
  "admin.loans.due_loans.a_year": "A year",
  "admin.loans.due_loans.you_can_t_change_it": "you can't change it",
  "admin.loans.due_loans.nothing_is_owed_on_it_any": "nothing is owed on it any more",
  "admin.loans.due_loans.a_reminder_went_out_in_the": "a reminder went out in the last 7 days",
  "admin.loans.due_loans.no_one_with_an_email_address":
    "no one with an email address may change it",
  "admin.loans.due_loans.the_email_couldn_t_be_queued":
    "the email couldn't be queued; try again later",
  "admin.loans.due_loans.remind_staff_about_number": "Remind staff about {number}",
  "admin.loans.due_loans.n_items": "{owed, plural, one {# item} other {# items}}",
  "admin.loans.due_loans.days": "{count, plural, one {# day} other {# days}}",
  "admin.movements.movements.you_may_not_see_this":
    "You may not see this: it needs Donor relations on the site.",
  "admin.movements.movements.number": "Number",
  "admin.movements.movements.day": "Day",
  "admin.movements.movements.reason": "Reason",
  "admin.movements.movements.status": "Status",
  "admin.movements.movements.overdue": " (overdue)",
  "admin.movements.movements.loading": "Loading…",
  "admin.movements.movements.site": "Site",
  "admin.movements.movements.accessioned_it_stays_so": "Accessioned: it stays so.",
  "admin.movements.movements.how": "How",
  "admin.movements.movements.what_came_in": "What came in",
  "admin.movements.movements.what_leaves": "What leaves",
  "admin.movements.movements.remove": "Remove",
  "admin.movements.movements.add_an_object": "Add an object",
  "admin.movements.movements.save": "Save",
  "admin.movements.movements.print_receipt": "Print receipt",
  "admin.movements.movements.accession_this": "Accession this",
  "admin.movements.movements.makes_an_accession_from_this":
    "Makes an accession from this intake, with its owner and objects, and marks the intake accessioned. Save any change above first.",
  "admin.movements.movements.accession_number": "Accession number",
  "admin.movements.movements.make_the_accession": "Make the accession",
  "admin.movements.movements.see_its_loan": "See its loan",
  "admin.movements.movements.see_its_accession": "See its accession",
  "admin.movements.movements.print_the_receipt": "Print the receipt",
  "admin.movements.movements.receipt_for_objects_received": "Receipt for objects received",
  "admin.movements.movements.receipt_for_objects_released": "Receipt for objects released",
  "admin.movements.movements.objects": "Objects",
  "admin.movements.movements.object": "Object",
  "admin.movements.movements.condition": "Condition",
  "admin.movements.movements.signed_for_the_owner_date":
    "Signed for the owner: ______________________   Date: ____________",
  "admin.movements.movements.signed_by_the_recipient_date":
    "Signed by the recipient: ______________________   Date: ____________",
  "admin.movements.movements.intake": "Intake",
  "admin.movements.movements.things_that_arrive_before_they_are":
    "Things that arrive before they are accessioned, or may never be: a deposit, an enquiry, a possible gift. Each gets an entry number and a receipt for the owner.",
  "admin.movements.movements.open": "Open",
  "admin.movements.movements.returned_to_the_owner": "Returned to the owner",
  "admin.movements.movements.kept": "Kept",
  "admin.movements.movements.closed": "Closed",
  "admin.movements.movements.enquiry": "Enquiry",
  "admin.movements.movements.for_identification": "For identification",
  "admin.movements.movements.offered_as_a_gift": "Offered as a gift",
  "admin.movements.movements.offered_for_sale": "Offered for sale",
  "admin.movements.movements.deposit": "Deposit",
  "admin.movements.movements.loan_in": "Loan in",
  "admin.movements.movements.commission": "Commission",
  "admin.movements.movements.found_in_the_collection": "Found in the collection",
  "admin.movements.movements.unsolicited": "Unsolicited",
  "admin.movements.movements.other": "Other",
  "admin.movements.movements.in_person": "In person",
  "admin.movements.movements.by_post": "By post",
  "admin.movements.movements.by_courier": "By courier",
  "admin.movements.movements.collected_by_staff": "Collected by staff",
  "admin.movements.movements.found": "Found",
  "admin.movements.movements.owner": "Owner",
  "admin.movements.movements.depositor_if_not_the_owner": "Depositor, if not the owner",
  "admin.movements.movements.object_exit": "Object exit",
  "admin.movements.movements.anything_that_leaves_for_any_reason":
    "Anything that leaves for any reason: a deposit going back, a loan out, a transfer, a disposal, conservation off site. Each gets an exit number and a receipt for the recipient.",
  "admin.movements.movements.planned": "Planned",
  "admin.movements.movements.done_it_has_left": "Done: it has left",
  "admin.movements.movements.returned": "Returned",
  "admin.movements.movements.cancelled": "Cancelled",
  "admin.movements.movements.return_to_the_owner": "Return to the owner",
  "admin.movements.movements.transfer": "Transfer",
  "admin.movements.movements.disposal": "Disposal",
  "admin.movements.movements.sale": "Sale",
  "admin.movements.movements.repatriation_nagpra": "Repatriation (NAGPRA)",
  "admin.movements.movements.conservation_off_site": "Conservation off site",
  "admin.movements.movements.photography": "Photography",
  "admin.movements.movements.research": "Research",
  "admin.movements.movements.collected": "Collected",
  "admin.movements.movements.recipient": "Recipient",
  "admin.movements.movements.authorised_by": "Authorised by",
  "admin.movements.movements.new_title": "New {title}",
  "admin.movements.movements.no_list_yet": "No {list} yet.",
  "admin.movements.movements.a_day_such_as_2026_12": "A day such as 2026-12-08.",
  "admin.movements.movements.entry_number": "Entry number",
  "admin.movements.movements.exit_number": "Exit number",
  "admin.movements.movements.day_it_arrived": "Day it arrived",
  "admin.movements.movements.day_planned": "Day planned",
  "admin.movements.movements.day_it_left": "Day it left",
  "admin.movements.movements.not_recorded": "Not recorded",
  "admin.movements.movements.day_it_was_authorised": "Day it was authorised",
  "admin.movements.movements.object_value": "Object {value}",
  "admin.movements.movements.condition_of_object_value": "Condition of object {value}",
  "admin.movements.movements.remove_object_value": "Remove object {value}",
  "admin.movements.movements.agreed_return_day": "Agreed return day",
  "admin.movements.movements.expected_back_by": "Expected back by",
  "admin.movements.movements.day_the_owner_accepted_the_receipt":
    "Day the owner accepted the receipt",
  "admin.movements.movements.day_it_came_back": "Day it came back",
  "admin.movements.movements.notes": "Notes",
  "admin.movements.movements.required_to_close_an_intake_or":
    "Required to close an intake or cancel an exit.",
  "admin.movements.movements.enter_title": "Enter {title}",
  "admin.movements.movements.day_received": "Day received",
  "admin.movements.movements.depositor": "Depositor",
  "admin.movements.movements.day_it_leaves": "Day it leaves",
  "admin.movements.movements.signed_for_organization_name_date":
    "Signed for {organizationName}: ______________________   Date: ____________",
  "admin.pastperfect.alike":
    "These rows of the contacts file look like the same person. Each comes in as a person of their own; merge them afterwards in Authorities.",
  "admin.pastperfect.alike_email": "Rows {rows}: the same email",
  "admin.pastperfect.alike_name": "Rows {rows}: the same name",
  "admin.pastperfect.begun":
    "These files were started on {day} and {count, plural, one {# thing was} other {# things were}} made then. Nothing is made twice: this goes on from there.",
  "admin.pastperfect.bring_records": "Bring in the people and records",
  "admin.pastperfect.bring_registers": "Bring in the rest",
  "admin.pastperfect.catalog":
    "{make, plural, one {# new draft} other {# new drafts}}{here, plural, =0 {} one {, and # already here by its number, which is left as it is} other {, and # already here by their numbers, which are left as they are}}",
  "admin.pastperfect.check": "Check the files",
  "admin.pastperfect.check_again": "Check again",
  "admin.pastperfect.checking": "Reading the files…",
  "admin.pastperfect.column": "{column} ({table})",
  "admin.pastperfect.columns": "Columns kept word for word in the staff notes: {count, number}",
  "admin.pastperfect.columns_help":
    "Every column Oculus has no place for is kept in the staff notes under its PastPerfect name. You can send a catalog's column to a field instead.",
  "admin.pastperfect.currency": "Currency of the amounts",
  "admin.pastperfect.currency_help": "Three letters, such as USD. PastPerfect doesn't say.",
  "admin.pastperfect.file": "{name} ({rows, plural, one {# row} other {# rows}})",
  "admin.pastperfect.files": "PastPerfect files",
  "admin.pastperfect.files_read": "What each file holds",
  "admin.pastperfect.filled":
    'PastPerfect has nothing for these fields, which the template must have, so they are filled with the title or "Not recorded in PastPerfect": {fields}.',
  "admin.pastperfect.go_on": "What was made so far is kept. Press the same button to go on.",
  "admin.pastperfect.intro":
    "Brings a PastPerfect 5 database into this site: objects, photos, archives and library books, contacts, accessions, receipts, memberships, gifts, locations, values and conditions. Everything comes in as staff-only drafts; nothing is published. Check the files first: nothing is saved until you press a button that says so.",
  "admin.pastperfect.kind.accessions": "Accessions",
  "admin.pastperfect.kind.archives": "Archives",
  "admin.pastperfect.kind.contacts": "Contacts",
  "admin.pastperfect.kind.custody": "Temporary custody",
  "admin.pastperfect.kind.donations": "Donations",
  "admin.pastperfect.kind.dues": "Membership dues",
  "admin.pastperfect.kind.exhibit_items": "Objects in exhibits",
  "admin.pastperfect.kind.exhibits": "Exhibits",
  "admin.pastperfect.kind.import": "The import",
  "admin.pastperfect.kind.library": "Library",
  "admin.pastperfect.kind.loan_items": "Objects on loan",
  "admin.pastperfect.kind.loans": "Outgoing loans",
  "admin.pastperfect.kind.locations": "Location history",
  "admin.pastperfect.kind.names": "People named in other tables",
  "admin.pastperfect.kind.objects": "Objects",
  "admin.pastperfect.kind.photos": "Photos",
  "admin.pastperfect.kind.pledges": "Pledges",
  "admin.pastperfect.leave_out": "Leave this file out",
  "admin.pastperfect.left":
    "These columns hold money with nothing to file it under, or facts Oculus has no place for, so they are not brought in: {columns}. Keep your PastPerfect copy for them.",
  "admin.pastperfect.matched": "People already here",
  "admin.pastperfect.matched_email": "Row {row}, {name}: {title} here has the same email",
  "admin.pastperfect.matched_help":
    "Each is linked to the person already here, whose details stay as they are. Tick one to make a separate person instead.",
  "admin.pastperfect.matched_name": "Row {row}, {name}: {title} here has the same name",
  "admin.pastperfect.memo_missing":
    "This table keeps its long texts in a file of the same name ending in .fpt. Choose that one too, or descriptions and notes will be missing.",
  "admin.pastperfect.more": "And {count, number} more.",
  "admin.pastperfect.never":
    "These columns can hold card, bank or social security numbers, so Oculus never reads them: {columns}.",
  "admin.pastperfect.not_permitted":
    "Only system managers can move a PastPerfect database into Oculus: it holds donors' details and values.",
  "admin.pastperfect.notes": "Staff notes",
  "admin.pastperfect.past": "Imports from PastPerfect",
  "admin.pastperfect.past_one":
    "{day}: {made, plural, one {# thing made} other {# things made}}{undone, plural, =0 {} other {, # undone}}{left, plural, =0 {} other {, # kept}}",
  "admin.pastperfect.place": "{table}, row {row}",
  "admin.pastperfect.progress": "{done, number} of {total, number} done. Keep this page open.",
  "admin.pastperfect.ran":
    "{made, number} made{here, plural, =0 {} other {, # already here}}{refused, plural, =0 {.} other {, # not brought in.}}",
  "admin.pastperfect.reauth": "Bringing in a whole database needs your password again.",
  "admin.pastperfect.reauth_undo": "Undoing an import needs your password again.",
  "admin.pastperfect.refused": "These won't come in as they are",
  "admin.pastperfect.refused_done": "These weren't brought in",
  "admin.pastperfect.stale": "Something changed. Check again before bringing anything in.",
  "admin.pastperfect.starting": "Starting…",
  "admin.pastperfect.step_records": "1. People and records",
  "admin.pastperfect.step_records_help":
    "Makes the people, their contact details and the catalog records. All of it can be undone, so look at the records before the next step.",
  "admin.pastperfect.step_registers": "2. Accessions, gifts, locations, values and the rest",
  "admin.pastperfect.step_registers_help":
    "Files what Oculus keeps for good: accessions, receipts, memberships, gifts, pledges, where things are, values, condition checks, exhibitions and loans. Undoing after this cancels or empties what it can, and a record with a location, a value or a condition check stays.",
  "admin.pastperfect.template": "Template for these records",
  "admin.pastperfect.thing.accession": "{count, plural, one {# accession} other {# accessions}}",
  "admin.pastperfect.thing.agent":
    "{count, plural, one {# person or organization} other {# people and organizations}}",
  "admin.pastperfect.thing.campaign": "{count, plural, one {# campaign} other {# campaigns}}",
  "admin.pastperfect.thing.condition":
    "{count, plural, one {# condition check} other {# condition checks}}",
  "admin.pastperfect.thing.contact":
    "{count, plural, one {# person's contact details} other {# people's contact details}}",
  "admin.pastperfect.thing.exhibition": "{count, plural, one {# exhibition} other {# exhibitions}}",
  "admin.pastperfect.thing.fund": "{count, plural, one {# fund} other {# funds}}",
  "admin.pastperfect.thing.gift": "{count, plural, one {# gift} other {# gifts}}",
  "admin.pastperfect.thing.intake":
    "{count, plural, one {# temporary custody receipt} other {# temporary custody receipts}}",
  "admin.pastperfect.thing.level":
    "{count, plural, one {# membership level} other {# membership levels}}",
  "admin.pastperfect.thing.loan": "{count, plural, one {# loan} other {# loans}}",
  "admin.pastperfect.thing.membership": "{count, plural, one {# membership} other {# memberships}}",
  "admin.pastperfect.thing.move":
    "{count, plural, one {# location of an object} other {# locations of objects}}",
  "admin.pastperfect.thing.number_type":
    "{count, plural, one {# kind of ID number} other {# kinds of ID number}}",
  "admin.pastperfect.thing.place":
    "{count, plural, one {# storage place} other {# storage places}}",
  "admin.pastperfect.thing.pledge": "{count, plural, one {# pledge} other {# pledges}}",
  "admin.pastperfect.thing.record": "{count, plural, one {# record} other {# records}}",
  "admin.pastperfect.thing.valuation": "{count, plural, one {# valuation} other {# valuations}}",
  "admin.pastperfect.title": "Move from PastPerfect",
  "admin.pastperfect.undo": "Undo this import",
  "admin.pastperfect.undo_ask": "Undo everything this import made that nobody has changed since?",
  "admin.pastperfect.undo_left": "These stay",
  "admin.pastperfect.undo_yes": "Yes, undo it",
  "admin.pastperfect.undoing": "Undoing…",
  "admin.pastperfect.undone": "{count, plural, one {# thing undone.} other {# things undone.}}",
  "admin.pastperfect.which_files":
    "In PastPerfect, use Utilities, then Export, one file for each catalog. Or choose the tables from its data folder (.dbf files, with the .fpt file beside each). You can choose them all at once.",
  "admin.pastperfect.would_make": "What would be made",
  "admin.people.admin_nav.administration": "Administration",
  "admin.people.audit.audit_trail": "Audit trail",
  "admin.people.audit.restored": "Restored after deletion",
  "admin.people.audit.every_change_to_records_their":
    "Every change to records, their files, places and shares, people and settings you may see, newest first. Deleted records keep their history here.",
  "admin.people.audit.you_don_t_have_a": "You don't have a role that shows the audit trail.",
  "admin.people.audit.filter_the_audit_trail": "Filter the audit trail",
  "admin.people.audit.person": "Person",
  "admin.people.audit.anyone": "Anyone",
  "admin.people.audit.record_id": "Record ID",
  "admin.people.audit.from": "From",
  "admin.people.audit.to": "To",
  "admin.people.audit.show": "Show",
  "admin.people.audit.loading": "Loading…",
  "admin.people.audit.no_changes_match": "No changes match.",
  "admin.people.audit.changes_newest_first": "Changes, newest first",
  "admin.people.audit.when": "When",
  "admin.people.audit.who": "Who",
  "admin.people.audit.what": "What",
  "admin.people.audit.details": "Details",
  "admin.people.audit.the_server_s_command_line": "The server's command line",
  "admin.people.audit.oculus_s_daily_clean_up": "Oculus's daily clean-up",
  "admin.people.audit.oculus_another_database_used_the":
    "Oculus (another database used the files folder)",
  "admin.people.audit.someone_at_the_other_organization": "Someone at the other organization",
  "admin.people.audit.someone_at_the_other_site": "Someone at the other site",
  "admin.people.audit.oculus_automatically": "Oculus (automatically)",
  "admin.people.audit.a_former_system_manager": "A former system manager",
  "admin.people.audit.oculus_s_virus_scanner": "Oculus's virus scanner",
  "admin.people.audit.oculus": "Oculus",
  "admin.people.audit.someone_outside_this_organization": "Someone outside this organization",
  "admin.people.audit.show_older_changes": "Show older changes",
  "admin.people.invite.invite_someone": "Invite someone",
  "admin.people.invite.only_system_managers_can_invite": "Only system managers can invite people.",
  "admin.people.invite.they_get_an_email_with":
    "They get an email with a link to join this organization. Give them roles once they have joined.",
  "admin.people.invite.invitation": "Invitation",
  "admin.people.invite.their_email_address": "Their email address",
  "admin.people.invite.the_link_works_for": "The link works for",
  "admin.people.invite.send_the_invitation": "Send the invitation",
  "admin.people.invite.no_role_from_here":
    "Someone invited from here joins with no role: give them one from their page. Add a team member, under Guided wizards, sends the role with the invitation.",
  "admin.people.invite.back_to_people": "Back to people",
  "admin.people.invite.an_invitation_is_on_its_way":
    "An invitation is on its way to {email}. It works until {expiresAt}.",
  "admin.people.invite.n_days": "{value, plural, one {# day} other {# days}}",
  "admin.people.people_list.people": "People",
  "admin.people.people_list.only_system_managers_and_site":
    "Only system managers and site managers can see people.",
  "admin.people.people_list.loading": "Loading…",
  "admin.people.people_list.everyone_in_this_organization": "Everyone in this organization.",
  "admin.people.people_list.people_who_work_on_the":
    "People who work on the sites you manage, and people with no role yet.",
  "admin.people.people_list.only_the_first_2_000": "Only the first 2,000 people are listed.",
  "admin.people.people_list.name": "Name",
  "admin.people.people_list.email": "Email",
  "admin.people.people_list.roles": "Roles",
  "admin.people.people_list.last_signed_in": "Last signed in",
  "admin.people.people_list.disabled": "Disabled",
  "admin.people.people_list.system_manager": "System manager",
  "admin.people.people_list.not_shown": "Not shown",
  "admin.people.people_list.no_role": "No role",
  "admin.people.people_list.n_people": "{count, plural, one {# person} other {# people}}",
  "admin.people.person.no_such_person": "No such person",
  "admin.people.person.person": "Person",
  "admin.people.person.there_is_no_such_person": "There is no such person you can see here.",
  "admin.people.person.back_to_people": "Back to people",
  "admin.people.person.loading": "Loading…",
  "admin.people.person.no_role_yet_a_system":
    "No role yet. A system manager gives a person their first role; after that you can see their details and manage their roles on your sites.",
  "admin.people.person.roles": "Roles",
  "admin.people.person.no_roles_you_can_see": "No roles you can see.",
  "admin.people.person.remove": "Remove…",
  "admin.people.person.they_lose_what_this_role": "They lose what this role lets them do at once.",
  "admin.people.person.give_a_role": "Give a role",
  "admin.people.person.role": "Role",
  "admin.people.person.choose_a_role": "Choose a role",
  "admin.people.person.site": "Site",
  "admin.people.person.choose_a_site": "Choose a site",
  "admin.people.person.every_site": "Every site",
  "admin.people.person.give_the_role": "Give the role",
  "admin.people.person.two_step_sign_in": "Two-step sign-in",
  "admin.people.person.not_in_use_never_set":
    "Not in use: never set up, or reset and not set up again yet.",
  "admin.people.person.this_system_manager_signs_in":
    "This system manager signs in with emailed codes, which are less secure than an authenticator app: anyone who can read their email could sign in as them. While they use emailed codes they can't reset other people's authenticator apps. An authenticator app is recommended, not required.",
  "admin.people.person.recent_wrong_code_alerts": "Recent wrong-code alerts",
  "admin.people.person.emailed_to_them_and_the": "emailed to them and the system managers",
  "admin.people.person.covered_by_an_earlier_email": "covered by an earlier email",
  "admin.people.person.email_not_sent_yet": "email not sent yet",
  "admin.people.person.reset_two_step_sign_in": "Reset two-step sign-in…",
  "admin.people.person.reset_their_two_step_sign": "Reset their two-step sign-in?",
  "admin.people.person.or_while_the_sign_in":
    ", or, while the sign-in rules allow password only, sign in with their password alone",
  "admin.people.person.you_sign_in_with_your":
    "You sign in with your password only, so you can't reset someone's authenticator app or a system manager's two-step sign-in. A system manager with two-step sign-in set up must do this.",
  "admin.people.person.your_own_code_from_your":
    "Your own code (from your app), or one of your recovery codes",
  "admin.people.person.password": "Password",
  "admin.people.person.send_a_password_reset_link": "Send a password reset link…",
  "admin.people.person.send_them_a_password_reset": "Send them a password reset link?",
  "admin.people.person.the_link_goes_to_their":
    "The link goes to their own email address; you never see it.",
  "admin.people.person.this_person_has_no_two":
    "This person has no two-step sign-in in use. Whoever reads their mailbox could choose a new password and set up two-step sign-in themselves, and so take over the account. Confirm who they are another way first, for example by phone or in person.",
  "admin.people.person.i_have_confirmed_who_they": "I have confirmed who they are another way",
  "admin.people.person.sessions": "Sessions",
  "admin.people.person.not_signed_in_anywhere": "Not signed in anywhere.",
  "admin.people.person.a_browser": "A browser",
  "admin.people.person.waiting_for_a_code": " (waiting for a code)",
  "admin.people.person.sign_them_out_everywhere": "Sign them out everywhere…",
  "admin.people.person.sign_them_out_everywhere_2": "Sign them out everywhere?",
  "admin.people.person.every_session_they_have_ends":
    "Every session they have ends now, in every organization.",
  "admin.people.person.system_manager": "System manager",
  "admin.people.person.they_manage_every_organization_person":
    "They manage every organization, person and setting on this server. Another system manager must confirm demoting or disabling them.",
  "admin.people.person.not_a_system_manager_a":
    "Not a system manager. A system manager manages every organization, person and setting on this server.",
  "admin.people.person.make_them_an_ordinary_account": "make them an ordinary account",
  "admin.people.person.disable_their_account": "disable their account",
  "admin.people.person.confirm": "Confirm…",
  "admin.people.person.cancel_the_request": "Cancel the request…",
  "admin.people.person.confirm_they_stop_being_a": "Confirm: they stop being a system manager?",
  "admin.people.person.confirm_disable_this_system_manager":
    "Confirm: disable this system manager's account?",
  "admin.people.person.only_someone_who_has_been":
    "Only someone who has been a system manager for a week before this was asked for may confirm it.",
  "admin.people.person.cancel_this_request": "Cancel this request?",
  "admin.people.person.ask_to_demote_or_disable": "Ask to demote or disable…",
  "admin.people.person.make_a_system_manager": "Make a system manager…",
  "admin.people.person.make_them_a_system_manager": "Make them a system manager?",
  "admin.people.person.they_will_manage_every_organization":
    "They will manage every organization, person and setting on this server. Removing them later needs a second system manager.",
  "admin.people.person.ask_another_system_manager_to": "Ask another system manager to confirm?",
  "admin.people.person.what_should_happen": "What should happen?",
  "admin.people.person.nothing_changes_until_another_system":
    "Nothing changes until another system manager confirms it with their own code.",
  "admin.people.person.account": "Account",
  "admin.people.person.a_system_manager_s_account":
    "A system manager's account is disabled only when another system manager confirms it: ask under System manager above.",
  "admin.people.person.enable_the_account": "Enable the account…",
  "admin.people.person.disable_the_account": "Disable the account…",
  "admin.people.person.disable_this_account": "Disable this account?",
  "admin.people.person.enable_this_account": "Enable this account?",
  "admin.people.person.they_can_t_sign_in":
    "They can't sign in to any organization, and every session ends now. Their roles stay.",
  "admin.people.person.they_can_sign_in_again":
    "They can sign in again with their password and two-step sign-in.",
  "admin.people.person.a_site_you_manage": "A site you manage",
  "admin.people.person.disabled": "Disabled",
  "admin.people.person.member_since_added_at_last_signed":
    "Member since {addedAt}. Last signed in {lastSignInAt}.",
  "admin.people.person.remove_grant_text": "Remove {grantText}?",
  "admin.people.person.remove_the_role": "Remove the role",
  "admin.people.person.the_role_was_removed": "The role was removed.",
  "admin.people.person.the_role_was_given": "The role was given.",
  "admin.people.person.with_codes_sent_by_email": "with codes sent by email",
  "admin.people.person.with_an_authenticator_app": "with an authenticator app",
  "admin.people.person.set_up_enrolled_at_what": "Set up {enrolledAt}{what}.",
  "admin.people.person.someone_typed_wrong_codes_for_this":
    "Someone typed wrong codes for this account {recentAlerts, plural, one {# time} other {# times}} in the last 30 days (last {lastAlertAt}). If it wasn't them, their password may be known to someone else.",
  "admin.people.person.at_n_wrong_codes_what":
    "{at}: {failures, plural, one {# wrong code} other {# wrong codes}}, {what}",
  "admin.people.person.reset_two_step_sign_in_2": "Reset two-step sign-in",
  "admin.people.person.two_step_sign_in_was_reset":
    "Two-step sign-in was reset. They are signed out everywhere, and a set-up code is on its way to their email.",
  "admin.people.person.two_step_sign_in_was_reset_2":
    "Two-step sign-in was reset and they are signed out, but the email didn't go. Reset again to send a new one.",
  "admin.people.person.their_authenticator_and_recovery_codes_stop":
    "Their authenticator and recovery codes stop working and they are signed out everywhere. They set it up again with a one-time code sent to their email{what}.",
  "admin.people.person.send_the_link": "Send the link",
  "admin.people.person.a_reset_link_is_on_its":
    "A reset link is on its way to their email. It works for 30 minutes.",
  "admin.people.person.signed_in_signed_in_at_last":
    "Signed in {signedInAt}, last used {lastSeenAt}",
  "admin.people.person.sign_them_out": "Sign them out",
  "admin.people.person.signed_out_of_n_sessions":
    "Signed out of {ended, plural, one {# session} other {# sessions}}.",
  "admin.people.person.requested_by_name_asked_requested_at":
    "{requestedByName} asked {requestedAt} to {what}. It waits for another system manager to confirm it, until {expiresAt}.",
  "admin.people.person.confirm_2": "Confirm",
  "admin.people.person.done_they_are_no_longer_a":
    "Done: they are no longer a system manager, and they are signed out.",
  "admin.people.person.done_their_account_is_disabled_and":
    "Done: their account is disabled and signed out everywhere.",
  "admin.people.person.cancel_the_request_2": "Cancel the request",
  "admin.people.person.the_request_is_cancelled_nothing_changed":
    "The request is cancelled. Nothing changed.",
  "admin.people.person.make_a_system_manager_2": "Make a system manager",
  "admin.people.person.they_are_a_system_manager_now":
    "They are a system manager now. They are signed out, and sign in again as one.",
  "admin.people.person.ask": "Ask",
  "admin.people.person.asked_another_system_manager_confirms_it":
    "Asked. Another system manager confirms it from this page within seven days.",
  "admin.people.person.they_stop_being_a_system_manager":
    "They stop being a system manager (their account and roles stay)",
  "admin.people.person.their_account_is_disabled_and_they":
    "Their account is disabled (and they stop being a system manager)",
  "admin.people.person.disable_the_account_2": "Disable the account",
  "admin.people.person.enable_the_account_2": "Enable the account",
  "admin.people.person.the_account_is_disabled_and_signed":
    "The account is disabled and signed out everywhere.",
  "admin.people.person.the_account_is_enabled_they_sign":
    "The account is enabled. They sign in again.",
  "admin.people.person.you_can_t_make_that_change": "You can't make that change.",
  "admin.people.person.that_person_or_role_isn_t":
    "That person or role isn't there any more. Reload the page.",
  "admin.people.person.this_is_the_last_active_system":
    "This is the last active system manager, so the account stays enabled.",
  "admin.people.person.that_has_been_asked_for_already":
    "That has been asked for already: it waits for another system manager.",
  "admin.people.person.that_request_was_confirmed_cancelled_or":
    "That request was confirmed, cancelled or is more than a week old. Reload the page.",
  "admin.people.person.another_system_manager_must_confirm_disabling":
    "Another system manager must confirm disabling a system manager.",
  "admin.people.person.the_first_account_is_always_a":
    "The first account is always a system manager.",
  "admin.people.person.they_already_have_that_role_there": "They already have that role there.",
  "admin.people.person.that_code_isn_t_right_use":
    "That code isn't right. Use a new code from your app, or a recovery code.",
  "admin.people.person.the_email_couldn_t_be_sent": "The email couldn't be sent. Try again.",
  "admin.people.person.oculus_can_t_send_email_yet":
    "Oculus can't send email yet, so this can't be done.",
  "admin.people.person.the_account_is_disabled_enable_it":
    "The account is disabled. Enable it first.",
  "admin.people.person.check_the_form_and_try_again": "Check the form and try again.",
  "admin.people.reauth.confirm_it_s_you": "Confirm it's you",
  "admin.people.reauth.for_changes_to_people": "For changes to people",
  "admin.people.reauth.and_a_code": " and a code",
  "admin.people.reauth.your_password": "Your password",
  "admin.people.reauth.code_from_your_app_or": "Code from your app, or a recovery code",
  "admin.people.reauth.confirm_and_continue": "Confirm and continue",
  "admin.people.reauth.cancel": "Cancel",
  "admin.people.reauth.email_me_a_code": "Email me a code",
  // A person's accounts at the sign-in providers (S-444, D-742).
  "admin.people.audit.provider_untied": "Untied the organization account of",
  "people.provider_accounts.title": "Organization accounts",
  "people.provider_accounts.lead":
    "The accounts they sign in to Oculus with, besides their password. Each was tied to them the first time they used it, and no other account there can sign in as them.",
  "people.provider_accounts.tied": "Tied on {when}",
  "people.provider_accounts.off": "Turned off in Sign-in rules",
  "people.provider_accounts.untie": "Untie",
  "people.provider_accounts.untie_title": "Untie their {label} account?",
  "people.provider_accounts.untie_label": "Untie the account",
  "people.provider_accounts.untie_body":
    "They are signed out wherever they signed in with it. The next {label} account that signs in with their email address and their Oculus code is tied to them instead, so first make sure that address there belongs to the right person. Their password still works.",
  "people.provider_accounts.untied":
    "Untied. They can sign in with {label} again to tie the account they use now.",
  // Confirming with the organization's own account (S-442, D-740).
  "admin.people.reauth.with_provider": "Confirm with {label} instead",
  "admin.people.reauth.provider_tab":
    "Sign in with {label} in the new tab. Then come back here and type your Oculus code.",
  "admin.people.reauth.use_password": "Use my password",
  "admin.people.reauth.tab_blocked":
    "Your browser blocked the new tab. Allow it for this site, or use your password.",
  "admin.people.reauth.provider_not_confirmed":
    "Oculus hasn't seen a new sign-in with {label} in the last 5 minutes. Try it again, or use your password.",
  "admin.people.reauth.we_sent_a_code_to_sent":
    "We sent a code to {sentTo}. It works for 10 minutes.",
  "admin.people.reauth.your_account_uses_an_authenticator_app":
    "Your account uses an authenticator app: type the code it shows.",
  "admin.people.reauth.oculus_can_t_send_email_here":
    "Oculus can't send email here: use your authenticator app or a recovery code.",
  "admin.people.reauth.that_password_or_code_isn_t": "That password or code isn't right.",
  "admin.people.reauth.enter_a_code_too_from_your":
    "Enter a code too: from your app or email, or a recovery code.",
  "admin.people.reauth.what_enter_your_password_what2_again":
    "{what}, enter your password{what2} again.",
  "admin.people.roles.roles": "Roles",
  "admin.people.roles.only_system_managers_and_site":
    "Only system managers and site managers can see roles.",
  "admin.people.roles.loading": "Loading…",
  "admin.people.roles.what_each_role_lets_a":
    "What each role lets a person do on the site where they hold it. Only system managers change System settings, sites, templates and vocabularies.",
  "admin.people.roles.these_are_oculus_s_built":
    "These are Oculus's built-in roles and can't be changed. Roles of your own come in a later update.",
  "admin.people.roles.built_in_roles_and_what": "Built-in roles and what they allow",
  "admin.people.roles.role": "Role",
  "admin.people.roles.yes": "Yes",
  "admin.people.roles.no": "No",
  "admin.people.shared.cancel": "Cancel",
  "admin.people.shared.every_site": "every site",
  "admin.people.shared.a_site_you_can_t_open": "a site you can't open",
  "admin.people.shared.one_exhibit_to_edit": "one exhibit to edit",
  "admin.people.shared.one_collection": "one collection",
  "admin.people.shared.role_on_site_scope": "{role} on {site}{scope}",
  "admin.readingroom.reading_room.reading_room_screens": "Reading room screens",
  "admin.readingroom.reading_room.researchers": "Researchers",
  "admin.readingroom.reading_room.checkouts": "Checkouts",
  "admin.readingroom.reading_room.reading_room": "Reading room",
  "admin.readingroom.reading_room.researcher": "Researcher",
  "admin.readingroom.reading_room.rules_agreed_by": "Rules agreed by",
  "admin.readingroom.reading_room.add_researcher": "Add researcher",
  "admin.readingroom.reading_room.save_researcher": "Save researcher",
  "admin.readingroom.reading_room.people_who_visit_the_reading":
    "People who visit the reading room. Private: only staff with the researcher permission see this list, and it is never public.",
  "admin.readingroom.reading_room.add_a_researcher": "Add a researcher",
  "admin.readingroom.reading_room.no_researchers_yet": "No researchers yet.",
  "admin.readingroom.reading_room.name": "Name",
  "admin.readingroom.reading_room.affiliation": "Affiliation",
  "admin.readingroom.reading_room.topic": "Topic",
  "admin.readingroom.reading_room.rules_agreed": "Rules agreed",
  "admin.readingroom.reading_room.no": "No",
  "admin.readingroom.reading_room.only_the_first_researchers_are":
    "Only the first researchers are listed.",
  "admin.readingroom.reading_room.a_researcher_of_the_reading": "A researcher of the reading room.",
  "admin.readingroom.reading_room.visits": "Visits",
  "admin.readingroom.reading_room.day_of_the_visit": "Day of the visit",
  "admin.readingroom.reading_room.record_a_visit": "Record a visit",
  "admin.readingroom.reading_room.no_visits_recorded": "No visits recorded.",
  "admin.readingroom.reading_room.requests_and_checkouts": "Requests and checkouts",
  "admin.readingroom.reading_room.enter_a_request": "Enter a request",
  "admin.readingroom.reading_room.request": "Request",
  "admin.readingroom.reading_room.box_folder_or_item": "Box, folder or item",
  "admin.readingroom.reading_room.note": "Note",
  "admin.readingroom.reading_room.add_the_request": "Add the request",
  "admin.readingroom.reading_room.delete_this_researcher": "Delete this researcher",
  "admin.readingroom.reading_room.on_the_researcher_s_request":
    "On the researcher's request: the researcher and their visits are removed. This can't be undone.",
  "admin.readingroom.reading_room.delete_this_researcher_2": "Delete this researcher?",
  "admin.readingroom.reading_room.their_record_and_visits_are":
    "Their record and visits are removed for good.",
  "admin.readingroom.reading_room.nothing_here": "Nothing here.",
  "admin.readingroom.reading_room.asked_for": "Asked for",
  "admin.readingroom.reading_room.where_it_stands": "Where it stands",
  "admin.readingroom.reading_room.actions": "Actions",
  "admin.readingroom.reading_room.a_record_you_can_t": "A record you can't open",
  "admin.readingroom.reading_room.what_researchers_asked_for_and":
    "What researchers asked for and what is out in the reading room. At closing time, “Out now” is what hasn't come back.",
  "admin.readingroom.reading_room.show": "Show",
  "admin.readingroom.reading_room.you_may_not_see_researchers_here":
    "You may not see researchers here: it needs the researcher permission.",
  "admin.readingroom.reading_room.email": "Email",
  "admin.readingroom.reading_room.phone": "Phone",
  "admin.readingroom.reading_room.topic_of_research": "Topic of research",
  "admin.readingroom.reading_room.reading_room_rules_agreed_on": "Reading room rules agreed on",
  "admin.readingroom.reading_room.a_day_such_as_2026_12": "A day, such as 2026-12-08.",
  "admin.readingroom.reading_room.not_recorded": "Not recorded",
  "admin.readingroom.reading_room.signed": "Signed",
  "admin.readingroom.reading_room.ticked_on_a_form": "Ticked on a form",
  "admin.readingroom.reading_room.photo_id_was_checked_never_write":
    "Photo ID was checked (never write its number down here)",
  "admin.readingroom.reading_room.delete": "Delete",
  "admin.readingroom.reading_room.requested": "Requested",
  "admin.readingroom.reading_room.out": "Out",
  "admin.readingroom.reading_room.returned": "Returned",
  "admin.readingroom.reading_room.cancelled": "Cancelled",
  "admin.readingroom.reading_room.this_request": "this request",
  "admin.readingroom.reading_room.asked_requested_on": "Asked {requestedOn}",
  "admin.readingroom.reading_room.out_out_at": "Out {outAt}",
  "admin.readingroom.reading_room.check_out": "Check out",
  "admin.readingroom.reading_room.check_in": "Check in",
  "admin.readingroom.reading_room.cancel": "Cancel",
  "admin.readingroom.reading_room.out_now_closing_time_list": "Out now (closing-time list)",
  "admin.readingroom.reading_room.requested_not_yet_out": "Requested, not yet out",
  "admin.readingroom.reading_room.everything": "Everything",
  "admin.records.authority_lookup.look_up_in": "Look up in",
  "admin.records.authority_lookup.words_to_look_up": "Words to look up",
  "admin.records.authority_lookup.looking_up": "Looking up…",
  "admin.records.authority_lookup.look_up": "Look up",
  "admin.records.authority_lookup.close": "Close",
  "admin.records.authority_lookup.only_the_words_above_are":
    "Only the words above are sent, nothing else about the record.",
  "admin.records.authority_lookup.nothing_found": "Nothing found.",
  "admin.records.authority_lookup.look_up_results": "Look-up results",
  "admin.records.authority_lookup.type_up_to_200_characters_of":
    "Type up to 200 characters of plain text.",
  "admin.records.authority_lookup.too_many_look_ups_in_a":
    "Too many look-ups in a minute. Wait a moment and try again.",
  "admin.records.authority_lookup.the_look_up_didn_t_answer":
    "The look-up didn't answer. Try again later, or paste the URI.",
  "admin.records.authority_lookup.look_up_field_label": "Look up {fieldLabel}",
  "admin.records.authority_lookup.use_label": "Use {label}",
  "admin.records.batch_upload.back_to_item_records": "Back to item records",
  "admin.records.batch_upload.add_many_files": "Add many files",
  "admin.records.batch_upload.choose_photos_scans_or_recordings":
    "Choose photos, scans or recordings, or a whole folder. Oculus reads each file's name for an ID number: a file named with the number of a record on this site goes onto that record, and every other file becomes a new draft. You see the plan first and can change any of it; nothing is saved until you start, and nothing is published.",
  "admin.records.batch_upload.loading": "Loading…",
  "admin.records.batch_upload.your_role_on_this_site":
    "Your role on this site doesn't include making records.",
  "admin.records.batch_upload.there_is_no_template_for":
    "There is no template for objects yet, so new drafts can't be made. A system manager adds templates.",
  "admin.records.batch_upload.no_template_allows_scans_and":
    "No template allows scans and recordings, so files can't be added yet. A system manager can allow them on a template in Settings.",
  "admin.records.batch_upload.the_files": "The files",
  "admin.records.batch_upload.ds5c740014_back_tif": "DS5C740014_back.tif",
  "admin.records.batch_upload.ds5c740014_2_jpg": "DS5C740014 (2).jpg",
  "admin.records.batch_upload.choose_files": "Choose files",
  "admin.records.batch_upload.choose_a_folder": "Choose a folder",
  "admin.records.batch_upload.reading_the_files_names": "Reading the files' names…",
  "admin.records.batch_upload.reading_the_files_own_details": "Reading the files' own details…",
  "admin.records.batch_upload.the_plan": "The plan",
  "admin.records.batch_upload.what_happened": "What happened",
  "admin.records.batch_upload.record_type_for_new_drafts": "Record type for new drafts",
  "admin.records.batch_upload.template_for_new_drafts": "Template for new drafts",
  "admin.records.batch_upload.number_in_the_file_s": "Number in the file's name",
  "admin.records.batch_upload.when_no_record_here_has": "When no record here has it yet.",
  "admin.records.batch_upload.the_files_own_details": "The files' own details",
  "admin.records.batch_upload.the_title_date_caption_keywords":
    "The title, date, caption, keywords and creator written into a photo, for its new draft's empty fields.",
  "admin.records.batch_upload.each_file_and_what_happens": "Each file and what happens to it",
  "admin.records.batch_upload.file": "File",
  "admin.records.batch_upload.what_happens": "What happens",
  "admin.records.batch_upload.note": "Note",
  "admin.records.batch_upload.open_the_record": "Open the record",
  "admin.records.batch_upload.start_again": "Start again",
  "admin.records.batch_upload.done_new_drafts_and_their":
    "Done. New drafts and their files wait on this site's item records; publish each one when it is ready.",
  "admin.records.batch_upload.done_but_some_files_failed":
    "Done, but some files failed: each says why. Open its record to try again.",
  "admin.records.batch_upload.the_file_is_empty": "The file is empty.",
  "admin.records.batch_upload.its_name_holds_value": "Its name holds {value}.",
  "admin.records.batch_upload.value_is_a_kind_record_which":
    "{value} is a {kind} record, which doesn't take an item's files. Open it to add the file there, or make a new draft.",
  "admin.records.batch_upload.ambiguous_is_held_by_records_number":
    "{ambiguous} is held by {records, number} records here. Add it from the right record's page, or make a new draft.",
  "admin.records.batch_upload.its_number_wasn_t_looked_up":
    "Its number wasn't looked up: this batch holds too many different numbers. Add fewer files at a time to check it.",
  "admin.records.batch_upload.no_record_here_has_first_yet": "No record here has {first} yet.",
  "admin.records.batch_upload.no_id_number_in_its_name": "No ID number in its name.",
  "admin.records.batch_upload.that_is_files_number_files_add":
    "That is {files, number} files. Add at most {MAX_BATCH_FILES, number} at a time.",
  "admin.records.batch_upload.the_files_names_couldn_t_be":
    "The files' names couldn't be checked: {problem}",
  "admin.records.batch_upload.you_may_not_make_records_here": "You may not make records here.",
  "admin.records.batch_upload.its_draft_couldn_t_be_made": "Its draft couldn't be made: {problem}",
  "admin.records.batch_upload.no_template_allows_scans_and_recordings":
    "No template allows scans and recordings, so the file can't be kept.",
  "admin.records.batch_upload.message_its_scan_record_was_made":
    "{message} Its scan record was made: open the record to try again.",
  "admin.records.batch_upload.made_a_new_draft_numbered_value": "Made a new draft numbered {value}",
  "admin.records.batch_upload.made_a_new_draft": "Made a new draft",
  "admin.records.batch_upload.with_the_file_s_own_details": "with the file's own details",
  "admin.records.batch_upload.the_file_s_own_details_didn":
    "The file's own details didn't fit the template's fields, so they were left out.",
  "admin.records.batch_upload.what_what2_and_added_the_file":
    "{what}{what2} and added the file.{what3}",
  "admin.records.batch_upload.the_record": "the record",
  "admin.records.batch_upload.added_to_title": "Added to {title}.",
  "admin.records.batch_upload.files_added_by_a_batch_upload": "Files added by a batch upload",
  "admin.records.batch_upload.at_most_max_batch_files_number":
    "At most {MAX_BATCH_FILES, number} files at a time. Only their names are read before you start. Name a file with its record's number to add it there, for example {name} or {name2}.",
  "admin.records.batch_upload.attach_number_to_add_to_records":
    "{attach, number} to add to records here, {new, number} new drafts, {skip, number} skipped.",
  "admin.records.batch_upload.done_number_added_failed_number_failed":
    "{done, number} added, {failed, number} failed, of {rows, number} files.",
  "admin.records.batch_upload.no_type": "No type",
  "admin.records.batch_upload.give_the_new_draft_that_number": "Give the new draft that number",
  "admin.records.batch_upload.leave_the_new_draft_without_a":
    "Leave the new draft without a number",
  "admin.records.batch_upload.fill_new_drafts_from_them": "Fill new drafts from them",
  "admin.records.batch_upload.leave_them_out": "Leave them out",
  "admin.records.batch_upload.add_to_title": "Add to {title}",
  "admin.records.batch_upload.new_draft_title_of": "New draft: {titleOf}",
  "admin.records.batch_upload.skip_it": "Skip it",
  "admin.records.batch_upload.what_happens_to_file": "What happens to {file}",
  "admin.records.batch_upload.add_attach_number_files": "Add {attach, number} files",
  "admin.records.batch_upload.the_digitized_event_couldn_t_be":
    "The \"Digitized\" event couldn't be added to {eventsMissed, plural, one {# record} other {# records}}; add it on the record's page if you need it.",
  "admin.records.batch_upload.planned": "Planned",
  "admin.records.batch_upload.adding": "Adding…",
  "admin.records.batch_upload.added": "Added",
  "admin.records.batch_upload.failed": "Failed",
  "admin.records.batch_upload.skipped": "Skipped",
  "admin.records.capture_queue_panel.waiting_on_this_phone": "Waiting on this phone",
  "admin.records.capture_queue_panel.nothing_waits_to_be_sent": "Nothing waits to be sent.",
  "admin.records.capture_queue_panel.the_server_can_t_be":
    " The server can't be reached just now: they are sent when the signal is back.",
  "admin.records.capture_queue_panel.these_are_kept_only_in":
    "These are kept only in this browser until the server has them. Signing out deletes anything not yet sent, and anything still here after 7 days.",
  "admin.records.capture_queue_panel.waiting_to_be_sent": "Waiting to be sent",
  "admin.records.capture_queue_panel.another_site": " (another site)",
  "admin.records.capture_queue_panel.try_again": "Try again",
  "admin.records.capture_queue_panel.send_now": "Send now",
  "admin.records.capture_queue_panel.new_draft_title": "New draft: {title}",
  "admin.records.capture_queue_panel.photo_entry_for_target_title":
    "Photo {entry}, for {targetTitle}",
  "admin.records.capture_queue_panel.the_server_didn_t_take_it": "The server didn't take it.",
  "admin.records.capture_queue_panel.waits_for_its_draft_which_the":
    "Waits for its draft, which the server didn't take.",
  "admin.records.capture_queue_panel.sending": "Sending…",
  "admin.records.capture_queue_panel.n_things_wait_to_be_sent":
    "{waiting, plural, one {# thing waits} other {# things wait}} to be sent.",
  "admin.records.capture_queue_panel.this_draft": "this draft",
  "admin.records.capture_queue_panel.this_photo": "this photo",
  "admin.records.capture_queue_panel.delete_what": "Delete {what}",
  "admin.records.controls.choose_one": "Choose one",
  "admin.records.controls.marked_staff_only_read_before":
    "Marked staff-only: read before publishing",
  "admin.records.controls.under_a_staff_only_unit": "Under a staff-only unit",
  "admin.records.controls.cancel": "Cancel",
  "admin.records.eac_cpf_panel.authority_record_eac_cpf": "Authority record (EAC-CPF)",
  "admin.records.eac_cpf_panel.download_this_record_as_eac":
    "Download this record as EAC-CPF, for other archives' systems. Staff-only fields are included, so don't publish this file as it is.",
  "admin.records.eac_cpf_panel.download_eac_cpf_2_0": "Download EAC-CPF 2.0",
  "admin.records.eac_cpf_panel.download_eac_cpf_1_x": "Download EAC-CPF 1.x",
  "admin.records.ead_import.import_a_finding_aid": "Import a finding aid",
  "admin.records.ead_import.read_an_ead_file_ead":
    "Read an EAD file (EAD 2002 or EAD3) into archival units. Checking it saves nothing; importing makes every unit as a draft, never published, and keeps the file with the import.",
  "admin.records.ead_import.the_file_and_how_to": "The file and how to read it",
  "admin.records.ead_import.choose_an_ead_file": "Choose an EAD file",
  "admin.records.ead_import.choose_another_file": "Choose another file",
  "admin.records.ead_import.no_file_chosen": "No file chosen.",
  "admin.records.ead_import.template_for_the_units": "Template for the units",
  "admin.records.ead_import.every_unit_follows_this_template":
    "Every unit follows this template. Values it has no field for go to its notes, or are listed below.",
  "admin.records.ead_import.identifier_type_for_the_file":
    "Identifier type for the file's unit IDs (optional)",
  "admin.records.ead_import.for_example_a_legacy_code":
    "For example a legacy code type. New records still get your own numbers.",
  "admin.records.ead_import.the_file_is_a_marc":
    "The file is a MARC record (MARCXML or .mrc), one collection or item",
  "admin.records.ead_import.fill_missing_required_text_and":
    "Fill missing required text and dates with “Not given in the imported finding aid.”",
  "admin.records.ead_import.checking": "Checking…",
  "admin.records.ead_import.check_the_file": "Check the file",
  "admin.records.ead_import.working_a_large_file_can": "Working. A large file can take a minute.",
  "admin.records.ead_import.checked_the_report_is_below": "Checked. The report is below.",
  "admin.records.ead_import.open_the_top_unit": "Open the top unit",
  "admin.records.ead_import.what_the_import_would_make": "What the import would make",
  "admin.records.ead_import.ead3": "EAD3",
  "admin.records.ead_import.ead_2002": "EAD 2002",
  "admin.records.ead_import.units_missing_required_values": "Units missing required values",
  "admin.records.ead_import.this_file_was_imported_before":
    "This file was imported before. Importing it again makes a second copy of every unit.",
  "admin.records.ead_import.import_it_again_as_a": "Import it again as a new copy",
  "admin.records.ead_import.levels_changed": "Levels changed",
  "admin.records.ead_import.names_in_the_file_for": "Names in the file (for agent records)",
  "admin.records.ead_import.warnings": "Warnings",
  "admin.records.ead_import.not_imported_from_the_file":
    "Not imported from the file (it is kept with the import)",
  "admin.records.ead_import.importing": "Importing…",
  "admin.records.ead_import.nothing_is_published_or_changed":
    "Nothing is published or changed by an import; existing records are never overwritten.",
  "admin.records.ead_import.show_all_items_number_title": "Show all {items, number}: {title}",
  "admin.records.ead_import.and_n_more_the_server_counted":
    "And {uncounted, plural, one {# more} other {# more}} the server counted but didn't list.",
  "admin.records.ead_import.this_file_was_imported_before_choose":
    "This file was imported before. Choose “Import it again as a new copy” to make its units again.",
  "admin.records.ead_import.the_virus_scanner_found_a_virus":
    "The virus scanner found a virus in this file, so nothing was imported and the file wasn't kept.",
  "admin.records.ead_import.this_file_is_larger_than_the":
    "This file is larger than the virus scanner takes, so it can't be imported.",
  "admin.records.ead_import.the_file_couldn_t_be_scanned":
    "The file couldn't be scanned for viruses just now, so nothing was imported. Try again in a minute.",
  "admin.records.ead_import.the_file_is_too_large_to":
    "The file is too large to import (at most 50 MB).",
  "admin.records.ead_import.you_can_t_add_archival_units":
    "You can't add archival units on this site.",
  "admin.records.ead_import.too_many_files_checked_in_the":
    "Too many files checked in the last minute. Wait a minute and try again.",
  "admin.records.ead_import.another_finding_aid_is_still_being":
    "Another finding aid is still being checked or imported. Wait for it to finish and try again.",
  "admin.records.ead_import.chosen_file": "Chosen: {file}",
  "admin.records.ead_import.don_t_import_unit_ids": "Don't import unit IDs",
  "admin.records.ead_import.the_file_marks_n_of_them":
    "The file marks {staffOnly, plural, one {# of them} other {# of them}} staff-only: read each before publishing it.",
  "admin.records.ead_import.imported_n_units_as_drafts_what":
    "Imported {created, plural, one {# unit} other {# units}} as drafts. {what}{link}",
  "admin.records.ead_import.n_archival_units_from_an_what":
    "{unitCount, plural, one {# archival unit} other {# archival units}} from an {what} file{what2}: {LEVELS}.",
  "admin.records.ead_import.n_units_are_missing_values_the":
    "{blocked, plural, one {# unit is} other {# units are}} missing values the template requires, so nothing can be imported yet. Fill required text and dates, or choose a template that doesn't require them.",
  "admin.records.ead_import.the_file_marks_n_units_as":
    "The file marks {staffOnlyUnits, plural, one {# unit} other {# units}} as staff-only. Their notes go only into staff-only fields, but their titles, identifiers, names and links are imported like any other unit's: read each one before publishing it.",
  "admin.records.ead_import.n_units": "{units, plural, one {# unit} other {# units}}",
  "admin.records.ead_import.import_n_units_as_drafts":
    "Import {unitCount, plural, one {# unit} other {# units}} as drafts",
  "admin.records.ead_import.job.needed":
    "This file has more units than one step imports, so it is imported in the background: you can leave this page and come back. Until it ends ({minutes, plural, one {about a minute} other {about # minutes}}), nobody else in your organization can add or move archival units, so choose a quiet time. Stay signed in until it is done.",
  "admin.records.ead_import.job.start": "Import {count, number} units in the background",
  "admin.records.ead_import.job.title": "Import in the background",
  "admin.records.ead_import.job.file": "File: {file}",
  "admin.records.ead_import.job.queued": "Starting.",
  "admin.records.ead_import.job.scanning": "Checking the file for viruses.",
  "admin.records.ead_import.job.planning": "Reading the file.",
  "admin.records.ead_import.job.making":
    "Making the units. Nobody else in your organization can add or move archival units until this ends.",
  "admin.records.ead_import.job.keeping": "Keeping the file with the import.",
  "admin.records.ead_import.job.stopping": "Stopping. Nothing it made is kept.",
  "admin.records.ead_import.job.progress": "{made, number} of {total, number} units made",
  "admin.records.ead_import.job.stop": "Stop the import",
  "admin.records.ead_import.job.stop_help":
    "An import makes every unit or none: stopping it removes what it has made so far.",
  "admin.records.ead_import.job.done":
    "{count, plural, one {Imported # unit as a draft.} other {Imported # units as drafts.}}",
  "admin.records.ead_import.job.staff_only":
    "{count, plural, one {The file marks # of them staff-only: read it before publishing it.} other {The file marks # of them staff-only: read each before publishing it.}}",
  "admin.records.ead_import.job.cancelled": "The import was stopped, and nothing was made.",
  "admin.records.ead_import.job.failed": "Nothing was imported. {why}",
  "admin.records.ead_import.job.failed_unknown": "Try again.",
  "admin.records.ead_import.job.signed_out":
    "You were signed out while it ran. Sign in, stay signed in, and import the file again.",
  "admin.records.ead_import.job.lost":
    "This import is no longer running: the server restarted. If it hadn't finished, nothing was made. Look for the finding aid in your records, and import the file again if it isn't there.",
  "admin.records.ead_import.job.running":
    "An import is already running for your organization. Wait for it to finish, then try again.",
  "admin.records.ead_import.job.busy":
    "The server is running as many imports as it can. Try again in a few minutes.",
  "admin.records.ead_panel.finding_aid_ead": "Finding aid (EAD)",
  "admin.records.ead_panel.download_this_unit_and_everything":
    "Download this unit and everything below it as an EAD finding aid. Staff-only fields are included and marked as staff-only, so don't publish this file as it is.",
  "admin.records.ead_panel.download_ead_2002_for_taro": "Download EAD 2002 (for TARO)",
  "admin.records.ead_panel.download_ead3": "Download EAD3",
  "admin.records.ead_panel.download_a_printable_pdf": "Download a printable PDF",
  "admin.records.ead_panel.download_marcxml": "Download MARCXML",
  "admin.records.ead_panel.download_marc_mrc": "Download MARC (.mrc)",
  "admin.records.ead_panel.or_download_this_unit_alone_as":
    "Or download this unit alone as a MARC record for library catalogues such as WorldCat. Staff-only fields are included as local notes (590) marked “Staff only”.",
  "admin.records.existing_scans.choose_files_already_in_oculus": "Choose files already in Oculus",
  "admin.records.existing_scans.search_this_site_s_scans":
    "Search this site's scans and recordings",
  "admin.records.existing_scans.words_from_a_title_or":
    "Words from a title, or leave empty to list the newest.",
  "admin.records.existing_scans.search": "Search",
  "admin.records.existing_scans.result_of_linking": "Result of linking",
  "admin.records.existing_scans.no_scans_or_recordings_found": "No scans or recordings found.",
  "admin.records.existing_scans.scans_and_recordings_you_may":
    "Scans and recordings you may choose",
  "admin.records.existing_scans.move_and_link": "Move and link",
  "admin.records.existing_scans.cancel": "Cancel",
  "admin.records.existing_scans.image": "Image",
  "admin.records.existing_scans.published": "Published",
  "admin.records.existing_scans.draft": "Draft",
  "admin.records.existing_scans.linked": "Linked.",
  "admin.records.existing_scans.you_may_not_change_this_scan": "You may not change this scan.",
  "admin.records.existing_scans.n_of_these_already_show_other":
    '{count, plural, one {"{titleOf}" already shows another item.} other {# of these already show other items.}} Linking moves them to this item.',
  "admin.records.existing_scans.link_n_files_to_this_item":
    "Link {picked, plural, one {# file} other {# files}} to this item",
  "admin.records.field_input.staff_only": "Staff only",
  "admin.records.field_input.rights_statement_or_license": "Rights statement or license",
  "admin.records.field_input.open_the_linked_record": "Open the linked record",
  "admin.records.field_input.a_unit_above": "a unit above",
  "admin.records.field_input.relationship": "Relationship",
  "admin.records.field_input.how_this_record_relates_to":
    "How this record relates to the one it links to.",
  "admin.records.field_input.an_edtf_date_1909_1909_04":
    "An EDTF date: 1909, 1909-04-25, 1909~ for about 1909, 195X for the 1950s.",
  "admin.records.field_input.a_number_such_as_12_or": "A number, such as 12 or 3.5.",
  "admin.records.field_input.one_to_three_sizes_in_one":
    "One to three sizes in one unit, such as 8 and 10 inches.",
  "admin.records.field_input.an_amount_with_at_most_two":
    "An amount with at most two decimals, and its currency.",
  "admin.records.field_input.hours_minutes_and_seconds_leave_out":
    "Hours, minutes and seconds; leave out any you don't need.",
  "admin.records.field_input.in_decimal_degrees_such_as_29":
    "In decimal degrees, such as 29.46 and -95.05.",
  "admin.records.field_input.an_email_address": "An email address.",
  "admin.records.field_input.a_phone_number_with_its_country":
    "A phone number, with its country code if it isn't local.",
  "admin.records.field_input.from_min_to_max": "From {min} to {max}.",
  "admin.records.field_input.at_least_min": "At least {min}.",
  "admin.records.field_input.at_most_max": "At most {max}.",
  "admin.records.field_input.required": "(required)",
  "admin.records.field_input.never_shown_on_public_sites": "Never shown on public sites.",
  "admin.records.field_input.not_said": "Not said",
  "admin.records.field_input.yes": "Yes",
  "admin.records.field_input.no": "No",
  "admin.records.field_input.none": "None",
  "admin.records.field_input.sub_required": "{sub} (required)",
  "admin.records.field_input.a_date_such_as_1921_or": "A date such as 1921 or 1921-05-03.",
  "admin.records.field_input.choose_a_unit": "Choose a unit",
  "admin.records.field_input.local_term": "Local term",
  "admin.records.field_input.inherited_from": "Inherited from",
  "admin.records.field_input.the_unit_above": "the unit above",
  "admin.records.field_input.inherited_a_value_here_replaces_it":
    "{inherited}. A value here replaces it for this record.",
  "admin.records.field_input.field_index_of_list_number": "{field} {index} of {list, number}",
  "admin.records.field_input.remove_field_index": "Remove {field} {index}",
  "admin.records.field_input.add_another_field": "Add another {field}",
  "admin.records.file_hold_queue.someone_who_may_publish_this":
    "Someone who may publish this record approves or rejects it.",
  "admin.records.file_hold_queue.it_is_taken_off_its":
    "It is taken off its record and never shown on the public site. To have it there again, it must be uploaded again.",
  "admin.records.file_hold_queue.files_waiting_for_approval": "Files waiting for approval",
  "admin.records.file_hold_queue.files_added_to_published_records":
    "Files added to published records, and removals of their files, held until someone who may publish the record approves. A file waiting to be added is not on the public site yet; one waiting to be removed is still there.",
  "admin.records.file_hold_queue.more_files_are_waiting_than":
    "More files are waiting than this list shows. Decide these, and the rest appear here.",
  "admin.records.file_hold_queue.no_files_are_waiting_for": "No files are waiting for approval.",
  "admin.records.file_hold_queue.you_don_t_have_permission_to":
    "You don't have permission to approve or reject files here.",
  "admin.records.file_hold_queue.someone_has_already_decided_this":
    "Someone has already decided this.",
  "admin.records.file_hold_queue.this_is_no_longer_waiting_it":
    "This is no longer waiting: it was decided, or its file or record is gone.",
  "admin.records.file_hold_queue.add_name_file_media_type": "Add {name} ({file}, {mediaType})",
  "admin.records.file_hold_queue.approved_name_on_record_title_the":
    "Approved: {name} on {recordTitle}. The public site shows it once it has been scanned.",
  "admin.records.file_hold_queue.rejected_name_was_taken_off_record":
    "Rejected: {name} was taken off {recordTitle}.",
  "admin.records.file_hold_queue.remove_name_file_media_type":
    "Remove {name} ({file}, {mediaType})",
  "admin.records.file_hold_queue.approved_name_was_removed_from_record":
    "Approved: {name} was removed from {recordTitle}.",
  "admin.records.file_hold_queue.rejected_name_stays_on_record_title":
    "Rejected: {name} stays on {recordTitle}.",
  "admin.records.file_hold_queue.what_asked_proposed_at_open_the":
    "{what}. Asked {proposedAt}. Open the record to look at the file.",
  "admin.records.file_hold_queue.approve_file": "Approve {file}",
  "admin.records.file_hold_queue.approve_removing_file": "Approve removing {file}",
  "admin.records.file_hold_queue.reject_file": "Reject {file}",
  "admin.records.file_hold_queue.keep_file": "Keep {file}",
  "admin.records.file_hold_queue.reject_file_2": "Reject {file}?",
  "admin.records.file_hold_queue.reject_the_file": "Reject the file",
  "admin.records.files_panel.none": "None",
  "admin.records.files_panel.waiting_for_approval": "Waiting for approval",
  "admin.records.files_panel.removal_waiting_for_approval": "Removal waiting for approval",
  "admin.records.files_panel.too_large_to_preview_on": "Too large to preview on this host",
  "admin.records.files_panel.files_marked_not_yet_scanned":
    "Files marked Not yet scanned were added before virus scanning was turned on. They can still be opened while they wait for their first scan. If the same file is uploaded again, every copy of it waits for that scan before it can be opened.",
  "admin.records.files_panel.files_marked_too_large_to":
    "Files marked Too large to scan are larger than the virus scanner accepts, so they have not been scanned for viruses. They were added before scanning was turned on or before its limit was lowered, and can still be opened: open them only if you trust where they came from.",
  "admin.records.files_panel.files": "Files",
  "admin.records.files_panel.photos_scans_and_other_files":
    "Photos, scans and other files kept with this record. Oculus reads each file to find what it really is, whatever its name says.",
  "admin.records.files_panel.this_record_is_published_a":
    "This record is published. A file you add here goes on its public site: at once, or after it is approved if your organization reviews changes to published records.",
  "admin.records.files_panel.add_files": "Add files",
  "admin.records.files_panel.cancel_uploads": "Cancel uploads",
  "admin.records.files_panel.uploads": "Uploads",
  "admin.records.files_panel.waiting": "Waiting",
  "admin.records.files_panel.it_is_taken_off_this":
    "It is taken off this record. Its copy on the server is deleted once no record uses it.",
  "admin.records.files_panel.it_is_taken_off_this_2":
    "It is taken off this record and never shown on the public site. To have it here again, it must be uploaded again.",
  "admin.records.files_panel.uploading": "Uploading…",
  "admin.records.files_panel.loading_the_player": "Loading the player…",
  "admin.records.files_panel.loading_the_files": "Loading the files…",
  "admin.records.files_panel.no_files_yet": "No files yet.",
  "admin.records.files_panel.a_file_marked_waiting_for":
    "A file marked Waiting for approval is not on the public site yet, and one marked Removal waiting for approval is still there, until someone who may publish this record decides.",
  "admin.records.files_panel.files_on_this_record": "Files on this record",
  "admin.records.files_panel.preview": "Preview",
  "admin.records.files_panel.name": "Name",
  "admin.records.files_panel.size": "Size",
  "admin.records.files_panel.type": "Type",
  "admin.records.files_panel.added": "Added",
  "admin.records.files_panel.virus_scan": "Virus scan",
  "admin.records.files_panel.approval": "Approval",
  "admin.records.files_panel.actions": "Actions",
  "admin.records.files_panel.view": "View",
  "admin.records.files_panel.play": "Play",
  "admin.records.files_panel.approve_name": "Approve {name}",
  "admin.records.files_panel.approved_name_the_public_site_shows":
    "Approved {name}. The public site shows it once it has been scanned.",
  "admin.records.files_panel.reject_name": "Reject {name}",
  "admin.records.files_panel.rejected_name_it_was_taken_off":
    "Rejected {name}. It was taken off this record.",
  "admin.records.files_panel.take_back_name": "Take back {name}",
  "admin.records.files_panel.took_back_name_it_is_off": "Took back {name}. It is off this record.",
  "admin.records.files_panel.approve_removing_name": "Approve removing {name}",
  "admin.records.files_panel.removed_name": "Removed {name}.",
  "admin.records.files_panel.keep_name": "Keep {name}",
  "admin.records.files_panel.kept_name_it_stays_on_this": "Kept {name}. It stays on this record.",
  "admin.records.files_panel.cancel_removing_name": "Cancel removing {name}",
  "admin.records.files_panel.name_stays_on_this_record_its":
    "{name} stays on this record: its removal was cancelled.",
  "admin.records.files_panel.scanning": "Scanning…",
  "admin.records.files_panel.clean": "Clean",
  "admin.records.files_panel.infected_quarantined": "Infected (quarantined)",
  "admin.records.files_panel.scan_failed": "Scan failed",
  "admin.records.files_panel.not_scanned": "Not scanned",
  "admin.records.files_panel.not_yet_scanned": "Not yet scanned",
  "admin.records.files_panel.too_large_to_scan": "Too large to scan",
  "admin.records.files_panel.waiting_for_a_scanner": "Waiting for a scanner",
  "admin.records.files_panel.download_once_the_scan_is_done": "Download once the scan is done",
  "admin.records.files_panel.download_once_a_scan_succeeds": "Download once a scan succeeds",
  "admin.records.files_panel.quarantined_can_t_be_downloaded": "Quarantined: can't be downloaded",
  "admin.records.files_panel.released_from_quarantine_download_once_a":
    "Released from quarantine: download once a virus scanner is set up and finds it clean",
  "admin.records.files_panel.n_bytes": "{bytes, plural, one {# byte} other {# bytes}}",
  "admin.records.files_panel.it_couldn_t_be_uploaded_try": "It couldn't be uploaded. Try again.",
  "admin.records.files_panel.it_is_larger_than_this_server": "It is larger than this server takes.",
  "admin.records.files_panel.it_is_larger_than_the_virus":
    "It is larger than the virus scanner accepts.",
  "admin.records.files_panel.your_organization_has_used_all_its":
    "Your organization has used all its space for files.",
  "admin.records.files_panel.the_server_is_running_out_of":
    "The server is running out of disk space. Ask whoever runs Oculus.",
  "admin.records.files_panel.the_file_is_empty": "The file is empty.",
  "admin.records.files_panel.its_name_can_t_be_kept":
    "Its name can't be kept: rename it and try again.",
  "admin.records.files_panel.someone_else_changed_this_record_reload":
    "Someone else changed this record. Reload it, then upload again.",
  "admin.records.files_panel.you_may_not_add_files_to": "You may not add files to this record.",
  "admin.records.files_panel.this_server_isn_t_set_up": "This server isn't set up to keep files.",
  "admin.records.files_panel.not_sent": "Not sent.",
  "admin.records.files_panel.it_is_larger_than_this_server_2":
    "It is larger than this server takes ({max}).",
  "admin.records.files_panel.added_it_waits_for_approval_before":
    "Added. It waits for approval before the public site shows it.",
  "admin.records.files_panel.added_2": "Added.",
  "admin.records.files_panel.cancelled": "Cancelled.",
  "admin.records.files_panel.removing_file_waits_for_approval_it":
    "Removing {file} waits for approval. It stays on the public site until someone who may publish this record approves it, here or under Waiting for review.",
  "admin.records.files_panel.removed_file": "Removed {file}.",
  "admin.records.files_panel.you_may_remove_only_the_files":
    "You may remove only the files you added yourself.",
  "admin.records.files_panel.its_removal_is_already_waiting_for":
    "Its removal is already waiting for approval.",
  "admin.records.files_panel.file_wasn_t_removed_why": "{file} wasn't removed. {why}",
  "admin.records.files_panel.someone_else_already_decided_it": "Someone else already decided it.",
  "admin.records.files_panel.you_may_not_decide_this": "You may not decide this.",
  "admin.records.files_panel.it_is_no_longer_waiting": "It is no longer waiting.",
  "admin.records.files_panel.nothing_changed_for_file_why": "Nothing changed for {file}. {why}",
  "admin.records.files_panel.viruses_were_found_in_n_files":
    "{infected, plural, one {A virus was found in one file. It is quarantined: no one can download or open it.} other {Viruses were found in # files. They are quarantined: no one can download or open them.}}",
  "admin.records.files_panel.files_up_to_max_file_bytes": "Files up to {maxFileBytes} each",
  "admin.records.files_panel.upload_of_name": "Upload of {name}",
  "admin.records.files_panel.sent_of_size_text": "{sent} of {sizeText}",
  "admin.records.files_panel.cancel_name": "Cancel {name}",
  "admin.records.files_panel.this_file": "this file",
  "admin.records.files_panel.remove_removing": "Remove {removing}?",
  "admin.records.files_panel.remove_the_file": "Remove the file",
  "admin.records.files_panel.reject_file": "Reject {file}?",
  "admin.records.files_panel.take_back_file": "Take back {file}?",
  "admin.records.files_panel.reject_the_file": "Reject the file",
  "admin.records.files_panel.take_the_file_back": "Take the file back",
  "admin.records.files_panel.done_added": "{done} added.",
  "admin.records.files_panel.the_files_couldn_t_be_loaded":
    "The files couldn't be loaded. {problem}",
  "admin.records.files_panel.preview_name": "Preview {name}",
  "admin.records.files_panel.play_name": "Play {name}",
  "admin.records.files_panel.download_name": "Download {name}",
  "admin.records.files_panel.remove_name": "Remove {name}",
  "admin.records.file_viewer.previous_image": "Previous image",
  "admin.records.file_viewer.next_image": "Next image",
  "admin.records.file_viewer.close_preview": "Close preview",
  "admin.records.file_viewer.this_image_can_t_be_shown":
    "This image can't be shown here: it is too large or not a plain image. Download it to see it.",
  "admin.records.file_viewer.this_file_is_no_longer_on":
    "This file is no longer on the record. Reload the page.",
  "admin.records.file_viewer.this_image_hasn_t_passed_its":
    "This image hasn't passed its virus scan yet, so it can't be shown. Try again in a moment.",
  "admin.records.file_viewer.a_virus_was_found_in_this":
    "A virus was found in this file. It is quarantined and can't be shown.",
  "admin.records.file_viewer.you_have_been_signed_out_sign":
    "You have been signed out. Sign in again to see this image.",
  "admin.records.file_viewer.too_many_files_are_open_at":
    "Too many files are open at once. Close some, then try again.",
  "admin.records.file_viewer.the_image_couldn_t_be_loaded":
    "The image couldn't be loaded. Try again in a moment, or download it.",
  "admin.records.file_viewer.preview_of_current": "Preview of {current}",
  "admin.records.file_viewer.image_at_of_count_number": "Image {at} of {count, number}",
  "admin.records.file_viewer.download_current": "Download {current}",
  "admin.records.history_panel.history": "History",
  "admin.records.history_panel.every_save_and_status_change":
    "Every save and status change is kept. Restoring an old version saves it as a new one, so nothing is lost.",
  "admin.records.history_panel.public_values_would_change": "Public values would change",
  "admin.records.history_panel.restoring_would_change_these_fields":
    "Restoring would change these fields, which are public now. Their old values may have been staff-only when they were saved. Confirm that they may be shown on public sites:",
  "admin.records.history_panel.loading_the_history": "Loading the history…",
  "admin.records.history_panel.versions_newest_first": "Versions, newest first",
  "admin.records.history_panel.current": " (current)",
  "admin.records.history_panel.save_or_discard_your_changes":
    "Save or discard your changes before restoring a version.",
  "admin.records.history_panel.title": "Title",
  "admin.records.history_panel.compare_two_versions": "Compare two versions",
  "admin.records.history_panel.from_version": "From version",
  "admin.records.history_panel.choose_a_version": "Choose a version",
  "admin.records.history_panel.to_version": "To version",
  "admin.records.history_panel.compare": "Compare",
  "admin.records.history_panel.field": "Field",
  "admin.records.history_panel.before": "Before",
  "admin.records.history_panel.after": "After",
  "admin.records.history_panel.none": "(none)",
  "admin.records.history_panel.you": "You",
  "admin.records.history_panel.someone_else": "Someone else",
  "admin.records.history_panel.version_version_can_t_be_restored":
    "Version {version} can't be restored: {issues}",
  "admin.records.history_panel.version_version": "Version {version}",
  "admin.records.history_panel.restore_version_version": "Restore version {version}?",
  "admin.records.history_panel.restore_and_confirm_these_values":
    "Restore and confirm these values",
  "admin.records.history_panel.restore_this_version": "Restore this version",
  "admin.records.history_panel.the_record_goes_back_to_how":
    "The record goes back to how it was in version {version}, saved as a new version. Its ID numbers and status stay as they are.",
  "admin.records.history_panel.the_history_couldn_t_be_loaded":
    "The history couldn't be loaded. {problem}",
  "admin.records.history_panel.version_version_what_action": "Version {version}{what}: {action}",
  "admin.records.history_panel.changed_changed_fields": "Changed: {changedFields}",
  "admin.records.history_panel.reason_reason": "Reason: {reason}",
  "admin.records.history_panel.view_version_version": "View version {version}",
  "admin.records.history_panel.restore_version_version_2": "Restore version {version}",
  "admin.records.history_panel.close_version_version": "Close version {version}",
  "admin.records.history_panel.versions_from_and_to_are_the":
    "Versions {from} and {to} are the same.",
  "admin.records.history_panel.from_version_from_to_version_to":
    "From version {from} to version {to}",
  "admin.records.item_files.files": "Files",
  "admin.records.item_files.photos_scans_and_recordings_of":
    "Photos, scans and recordings of this item. Each file is kept as its own scan record, linked to this item, where you can view, download or remove it.",
  "admin.records.item_files.new_files_start_as_drafts":
    "New files start as drafts: publish each one from its own page to show it on the public site.",
  "admin.records.item_files.no_template_allows_scans_and":
    "No template allows scans and recordings, so files can't be added yet. A system manager can allow them on a template in Settings.",
  "admin.records.item_files.add_files": "Add files",
  "admin.records.item_files.choose_files_already_in_oculus": "Choose files already in Oculus",
  "admin.records.item_files.take_photos": "Take photos",
  "admin.records.item_files.files_being_added": "Files being added",
  "admin.records.item_files.waiting": "Waiting",
  "admin.records.item_files.this_item_s_files_couldn":
    "This item's files couldn't be listed. Reload to try again.",
  "admin.records.item_files.no_files_yet": "No files yet.",
  "admin.records.item_files.this_item_s_files": "This item's files",
  "admin.records.item_files.image": "Image",
  "admin.records.item_files.published": "Published",
  "admin.records.item_files.draft": "Draft",
  "admin.records.item_files.the_file_is_empty": "The file is empty.",
  "admin.records.item_files.untitled_file": "Untitled file",
  "admin.records.item_files.you_may_not_add_records_here": "You may not add records here.",
  "admin.records.item_files.its_record_couldn_t_be_made": "Its record couldn't be made: {problem}",
  "admin.records.item_files.added": "Added.",
  "admin.records.item_files.error_its_record_was_made_open":
    "{error} Its record was made: open it below to try again.",
  "admin.records.item_files.adding_name": "Adding {name}",
  "admin.records.item_files.sent_of_size_text": "{sent} of {sizeText}",
  "admin.records.item_files.n_files": "{count, plural, one {# file} other {# files}}",
  "admin.records.item_files.order_lead":
    "The public site shows them in this order, and the first is the item's main picture.",
  "admin.records.item_files.up": "Up",
  "admin.records.item_files.down": "Down",
  "admin.records.item_files.move_up": "Move {title} up",
  "admin.records.item_files.move_down": "Move {title} down",
  "admin.records.item_files.order_not_permitted":
    "The order couldn't be saved: on a published item, only people who may publish here can change it.",
  "admin.records.item_files.order_failed": "The order couldn't be saved: {problem}",
  "admin.records.item_list.item_records_every_photo_letter":
    "Item records: every photo, letter, map, recording and object on this site. Search them, or narrow the list by status and type.",
  "admin.records.item_list.add_many_files": "Add many files",
  "admin.records.item_list.item_records": "Item records",
  "admin.records.item_list.search_this_site_s_records": "Search this site's records",
  "admin.records.item_list.words_from_titles_and_fields":
    "Words from titles and fields, or an ID number.",
  "admin.records.item_list.search": "Search",
  "admin.records.item_list.clear_search": "Clear search",
  "admin.records.item_list.status": "Status",
  "admin.records.item_list.record_type": "Record type",
  "admin.records.item_list.order": "Order",
  "admin.records.item_list.search_results_come_best_match": "Search results come best match first.",
  "admin.records.item_list.loading_records": "Loading records…",
  "admin.records.item_list.load_the_records_again": "Load the records again",
  "admin.records.item_list.no_records_match_try_other":
    "No records match. Try other words, or clear the filters.",
  "admin.records.item_list.this_site_has_no_records": "This site has no records yet.",
  "admin.records.item_list.catalog_the_first_item": "Catalog the first item",
  "admin.records.item_list.search_results": "Search results",
  "admin.records.item_list.records": "Records",
  "admin.records.item_list.title": "Title",
  "admin.records.item_list.kind_and_type": "Kind and type",
  "admin.records.item_list.last_changed": "Last changed",
  "admin.records.item_list.keep_as_a_set": "Keep as a set",
  "admin.records.item_list.keep_the_records_on_this":
    "Keep the records on this page as a set, named",
  "admin.records.item_list.pages": "Pages",
  "admin.records.item_list.previous_page": "Previous page",
  "admin.records.item_list.next_page": "Next page",
  "admin.records.item_list.catalog_an_item": "Catalog an item",
  "admin.records.item_list.any_status": "Any status",
  "admin.records.item_list.any_type": "Any type",
  "admin.records.item_list.best_match": "Best match",
  "admin.records.item_list.last_changed_first": "Last changed first",
  "admin.records.item_list.title_a_to_z": "Title, A to Z",
  "admin.records.item_list.the_records_couldn_t_be_loaded":
    "The records couldn't be loaded. {problem}",
  "admin.records.item_list.what_page_pages_number": "{what}, page {pages, number}",
  "admin.records.name_composer.build_the_name_from_its": "Build the name from its parts",
  "admin.records.name_composer.the_authorized_form_of_the": "The authorized form of the name",
  "admin.records.name_composer.in_the_order_the_library":
    "In the order the Library of Congress's name headings use (DACS 10.1). The title is public once the record is published, so leave out what shouldn't be shown, such as a living person's birth date or a family's address.",
  "admin.records.name_composer.surname_or_the_one_name": "Surname, or the one name",
  "admin.records.name_composer.name": "Name",
  "admin.records.name_composer.forenames": "Forenames",
  "admin.records.name_composer.fuller_form_of_initials": "Fuller form of initials",
  "admin.records.name_composer.thomas_for_t": "Thomas, for T.",
  "admin.records.name_composer.title_or_epithet": "Title or epithet",
  "admin.records.name_composer.jr_captain_king_of_england": "Jr., Captain, King of England",
  "admin.records.name_composer.subordinate_units": "Subordinate units",
  "admin.records.name_composer.one_per_line_from_the": "One per line, from the highest down.",
  "admin.records.name_composer.dates": "Dates",
  "admin.records.name_composer.1880_1950_1946_active_1890":
    "1880-1950, 1946-, active 1890, or EDTF such as 1880/1950.",
  "admin.records.name_composer.place": "Place",
  "admin.records.name_composer.prominent_member": "Prominent member",
  "admin.records.name_composer.type_the_name_to_see": "Type the name to see the heading.",
  "admin.records.name_composer.use_as_the_title": "Use as the title",
  "admin.records.name_composer.close": "Close",
  "admin.records.name_composer.reads_name": "Reads: {name}",
  "admin.records.proposal_queue.loading_the_change": "Loading the change…",
  "admin.records.proposal_queue.the_change_or_its_record":
    "The change or its record can't be read any more: it was decided, or the record was moved or deleted.",
  "admin.records.proposal_queue.this_change_can_t_be":
    "This change can't be shown: what was proposed isn't a record. Reject it, and ask for it to be proposed again.",
  "admin.records.proposal_queue.the_proposed_fields_are_the":
    "The proposed fields are the same as the record's now.",
  "admin.records.proposal_queue.field": "Field",
  "admin.records.proposal_queue.now": "Now",
  "admin.records.proposal_queue.proposed": "Proposed",
  "admin.records.proposal_queue.none": "(none)",
  "admin.records.proposal_queue.the_change_also_sets_the":
    "The change also sets the record's ID numbers to these, in place of the ones it has now:",
  "admin.records.proposal_queue.no_id_numbers_at_all": "No ID numbers at all.",
  "admin.records.proposal_queue.hide_what_this_change_does": "Hide what this change does",
  "admin.records.proposal_queue.show_what_this_change_does": "Show what this change does",
  "admin.records.proposal_queue.your_reason_optional": "Your reason (optional)",
  "admin.records.proposal_queue.approve": "Approve",
  "admin.records.proposal_queue.reject": "Reject",
  "admin.records.proposal_queue.someone_who_may_publish_on":
    "Someone who may publish on this site approves or rejects it.",
  "admin.records.proposal_queue.you_proposed_this_change": "You proposed this change.",
  "admin.records.proposal_queue.withdraw_my_change": "Withdraw my change",
  "admin.records.proposal_queue.changes_waiting_for_approval": "Changes waiting for approval",
  "admin.records.proposal_queue.edits_of_published_records_held":
    "Edits of published records, held until someone who may publish approves them. Approving publishes the change; rejecting keeps the record as it is.",
  "admin.records.proposal_queue.loading_the_changes_waiting_for":
    "Loading the changes waiting for approval…",
  "admin.records.proposal_queue.load_the_changes_again": "Load the changes again",
  "admin.records.proposal_queue.none_of_the_changes_read":
    "None of the changes read so far are of this site's records.",
  "admin.records.proposal_queue.no_changes_are_waiting_for": "No changes are waiting for approval.",
  "admin.records.proposal_queue.more_changes_are_waiting_than":
    "More changes are waiting than are shown here.",
  "admin.records.proposal_queue.show_more_changes": "Show more changes",
  "admin.records.proposal_queue.you_don_t_have_permission_to":
    "You don't have permission to approve or reject changes here.",
  "admin.records.proposal_queue.the_record_has_changed_since_this":
    "The record has changed since this was proposed, so it can't be applied and has been closed. Ask for it to be proposed again.",
  "admin.records.proposal_queue.someone_has_already_decided_this_change":
    "Someone has already decided this change.",
  "admin.records.proposal_queue.the_person_who_proposed_this_change":
    "The person who proposed this change may no longer edit this record, so it can't be approved. Reject it; if the change is right, propose it again yourself.",
  "admin.records.proposal_queue.this_change_is_no_longer_here":
    "This change is no longer here: it was decided, or its record was moved or deleted.",
  "admin.records.proposal_queue.the_change_can_t_be_applied":
    "The change can't be applied as it was proposed: the record or its rules have changed since. Reject it, and ask for it to be proposed again.",
  "admin.records.proposal_queue.current": "Current",
  "admin.records.proposal_queue.former": "Former",
  "admin.records.proposal_queue.the_change_couldn_t_be_loaded":
    "The change couldn't be loaded. {problem}",
  "admin.records.proposal_queue.the_record_has_been_saved_since":
    "The record has been saved since this was proposed (it is at version {version}; the change started from version {baseVersion}), so the change can't be applied. Below is what it would change in the record as it is now. Reject it, and ask for it to be proposed again.",
  "admin.records.proposal_queue.what_the_change_of_title_would":
    "What the change of {title} would change",
  "admin.records.proposal_queue.what_the_change_of_title_does": "What the change of {title} does",
  "admin.records.proposal_queue.only_the_person_who_proposed_a":
    "Only the person who proposed a change can withdraw it.",
  "admin.records.proposal_queue.this_change_has_already_been_decided":
    "This change has already been decided or withdrawn.",
  "admin.records.proposal_queue.a_deleted_record": "A deleted record",
  "admin.records.proposal_queue.approved_and_published_the_change_of":
    "Approved and published: the change of {title}.",
  "admin.records.proposal_queue.rejected_the_change_of_title_the":
    "Rejected: the change of {title}. The record stays as it was.",
  "admin.records.proposal_queue.withdrawn_your_change_of_title_the":
    "Withdrawn: your change of {title}. The record stays as it was.",
  "admin.records.proposal_queue.proposed_proposed_at_from_version_base":
    "Proposed {proposedAt}, from version {baseVersion}.",
  "admin.records.proposal_queue.reason_given_reason": "Reason given: {reason}",
  "admin.records.proposal_queue.decide_the_change_of_title": "Decide the change of {title}",
  "admin.records.proposal_queue.your_change_of_title": "Your change of {title}",
  "admin.records.proposal_queue.the_next_changes_couldn_t_be":
    "The next changes couldn't be loaded. {problem}",
  "admin.records.proposal_queue.none_of_the_next_changes_are":
    "None of the next changes are of this site's records.",
  "admin.records.proposal_queue.n_more_changes_shown":
    "{added, plural, one {# more change} other {# more changes}} shown.",
  "admin.records.proposal_queue.the_changes_couldn_t_be_loaded":
    "The changes couldn't be loaded. {problem}",
  "admin.records.quick_capture.loading": "Loading…",
  "admin.records.quick_capture.open_the_full_record": "Open the full record",
  "admin.records.quick_capture.photos_are_added_here_to":
    "Photos are added here to items and archival units only. Open the record to add its files.",
  "admin.records.quick_capture.you_may_not_add_photos": "You may not add photos to this record.",
  "admin.records.quick_capture.quick_capture": "Quick capture",
  "admin.records.quick_capture.add_photos_to_a_record": "Add photos to a record",
  "admin.records.quick_capture.id_number_or_title": "ID number or title",
  "admin.records.quick_capture.find": "Find",
  "admin.records.quick_capture.nothing_found_try_another_number":
    "Nothing found. Try another number, or start a new draft.",
  "admin.records.quick_capture.records_found": "Records found",
  "admin.records.quick_capture.no_template_allows_scans_and":
    "No template allows scans and recordings, so photos can't be added yet.",
  "admin.records.quick_capture.take_photos": "Take photos",
  "admin.records.quick_capture.start_a_new_draft": "Start a new draft",
  "admin.records.quick_capture.you_may_not_add_records": "You may not add records on this site.",
  "admin.records.quick_capture.what_is_it": "What is it?",
  "admin.records.quick_capture.choose_a_record_type": "Choose a record type",
  "admin.records.quick_capture.title": "Title",
  "admin.records.quick_capture.save_the_draft": "Save the draft",
  "admin.records.quick_capture.untitled_file": "Untitled file",
  "admin.records.quick_capture.n_files_were_empty_and_not":
    "{empty, plural, one {# file was} other {# files were}} empty and not kept.",
  "admin.records.quick_capture.n_photos_are_kept_on_this":
    "{kept, plural, one {# photo is} other {# photos are}} kept on this phone until sent.",
  "admin.records.quick_capture.the_server_can_t_be_reached":
    "The server can't be reached, so this draft is kept on this phone and sent when the signal is back. You can take its photos now.",
  "admin.records.quick_capture.saved_as_a_draft_take_its":
    "Saved as a draft. Take its photos below.",
  "admin.records.quick_capture.photos_and_a_few_details_from":
    "Photos and a few details from the stacks, for {siteName}. Everything you add here starts as a draft.",
  "admin.records.quick_capture.title_chosen": "{title} (chosen)",
  "admin.records.quick_capture.name_a_new_draft_kept_on":
    "{name} (a new draft, kept on this phone until sent)",
  "admin.records.rapid_entry.loading": "Loading…",
  "admin.records.rapid_entry.rapid_entry_adds_records_below":
    "Rapid entry adds records below an archival unit.",
  "admin.records.rapid_entry.no_template_here_applies_to":
    "No template here applies to archival units.",
  "admin.records.rapid_entry.one_row_per_file_or":
    "One row per file or item. Each row is saved as a draft. Leave a row empty to skip it.",
  "admin.records.rapid_entry.template": "Template",
  "admin.records.rapid_entry.new_records": "New records",
  "admin.records.rapid_entry.row": "Row",
  "admin.records.rapid_entry.level": "Level",
  "admin.records.rapid_entry.result": "Result",
  "admin.records.rapid_entry.saved": "Saved",
  "admin.records.rapid_entry.looks_right": "Looks right",
  "admin.records.rapid_entry.add_five_rows": "Add five rows",
  "admin.records.rapid_entry.check": "Check",
  "admin.records.rapid_entry.save_the_rows_as_drafts": "Save the rows as drafts",
  "admin.records.rapid_entry.working": "Working…",
  "admin.records.rapid_entry.file": "File",
  "admin.records.rapid_entry.item": "Item",
  "admin.records.rapid_entry.subseries": "Subseries",
  "admin.records.rapid_entry.series": "Series",
  "admin.records.rapid_entry.box": "Box",
  "admin.records.rapid_entry.folder": "Folder",
  "admin.records.rapid_entry.title": "Title",
  "admin.records.rapid_entry.saved_n_drafts":
    "Saved {saved, plural, one {# draft} other {# drafts}}.",
  "admin.records.rapid_entry.n_rows_still_need_work":
    "{left, plural, one {# row} other {# rows}} still {left, plural, one {needs} other {need}} work.",
  "admin.records.rapid_entry.back_to_title": "Back to {title}",
  "admin.records.rapid_entry.add_records_below_title": "Add records below {title}",
  "admin.records.rapid_entry.fill_down": "Fill down",
  "admin.records.rapid_entry.level_row_value": "Level, row {value}",
  "admin.records.rapid_entry.label_row_value": "{label}, row {value}",
  "admin.records.record_editor.loading_the_record": "Loading the record…",
  "admin.records.record_editor.record_not_found": "Record not found",
  "admin.records.record_editor.record_not_loaded": "Record not loaded",
  "admin.records.record_editor.there_is_no_such_record":
    "There is no such record, or it isn't one you can open.",
  "admin.records.record_editor.back_to_item_records": "Back to item records",
  "admin.records.record_editor.another_site": "another site",
  "admin.records.record_editor.open_it_there": "Open it there",
  "admin.records.record_editor.loading": "Loading…",
  "admin.records.record_editor.catalog_an_item": "Catalog an item",
  "admin.records.record_editor.your_role_on_this_site":
    "Your role on this site doesn't include making records.",
  "admin.records.record_editor.choose_what_you_are_cataloging":
    "Choose what you are cataloging. The form then asks for what that kind of record needs.",
  "admin.records.record_editor.kind_of_record": "Kind of record",
  "admin.records.record_editor.record_type": "Record type",
  "admin.records.record_editor.optional_your_organization_s_own":
    "Optional: your organization's own types, such as Photograph or Oral history.",
  "admin.records.record_editor.there_is_no_template_for":
    "There is no template for this kind of record yet. A system manager adds templates.",
  "admin.records.record_editor.template": "Template",
  "admin.records.record_editor.the_fields_the_record_has": "The fields the record has.",
  "admin.records.record_editor.start_cataloging": "Start cataloging",
  "admin.records.record_editor.status": "Status",
  "admin.records.record_editor.save_or_discard_your_changes":
    "Save or discard your changes before changing the status.",
  "admin.records.record_editor.publish_a_unit_that_was":
    "Publish a unit that was marked staff-only?",
  "admin.records.record_editor.the_finding_aid_this_unit":
    "The finding aid this unit was imported from marked it staff-only. Its title, dates, names, identifiers and links are in ordinary fields, so publishing puts them on the public site. Your confirmation is kept in the record's history with your name.",
  "admin.records.record_editor.this_record_is_published_but":
    "This record is published, but no public site shows it yet: its template has no Dublin Core mapping that fits it.",
  "admin.records.record_editor.if_you_publish_this_record":
    "If you publish this record, no public site will show it yet: its template has no Dublin Core mapping that fits it.",
  "admin.records.record_editor.leave_without_saving": "Leave without saving?",
  "admin.records.record_editor.you_have_changes_to_this":
    "You have changes to this record that are not saved.",
  "admin.records.record_editor.propose_this_change_for_review": "Propose this change for review?",
  "admin.records.record_editor.this_record_is_published_and":
    "This record is published, and this organization reviews changes before they reach the public site. Your change was not saved. Propose it, and someone who may publish here approves or rejects it; until then the published record stays as it is and your changes stay on this screen.",
  "admin.records.record_editor.why_this_change_is_needed": "Why this change is needed (optional)",
  "admin.records.record_editor.the_reviewer_sees_this_with":
    "The reviewer sees this with your change.",
  "admin.records.record_editor.reload_the_latest_version": "Reload the latest version",
  "admin.records.record_editor.keep_my_changes_on_screen": "Keep my changes on screen",
  "admin.records.record_editor.reloading_discards_your_changes_to":
    "Reloading discards your changes. To keep them, copy them first, reload, then make them again.",
  "admin.records.record_editor.this_record_s_template_can":
    "This record's template can't be read, so its fields can't be edited here.",
  "admin.records.record_editor.record": "Record",
  "admin.records.record_editor.you_can_read_this_record":
    "You can read this record. Your role doesn't include editing it.",
  "admin.records.record_editor.title_required": "Title (required)",
  "admin.records.record_editor.level_required": "Level (required)",
  "admin.records.record_editor.fonds_holds_everything_from_one":
    "Fonds holds everything from one source; series, collection, file and item sit below.",
  "admin.records.record_editor.filed_under_record_id": "Filed under (record ID)",
  "admin.records.record_editor.the_id_of_the_unit":
    "The ID of the unit this one sits in. Leave empty for a fonds.",
  "admin.records.record_editor.filed_in_collection_record_id": "Filed in collection (record ID)",
  "admin.records.record_editor.the_id_of_the_one":
    "The ID of the one collection, series, file or fonds this item belongs to. Leave empty if it is in none. The Collections screen and batch filing file items too.",
  "admin.records.record_editor.file_type_required": "File type (required)",
  "admin.records.record_editor.the_media_type_such_as":
    "The media type, such as image/tiff or audio/wav.",
  "admin.records.record_editor.scan_of_record_id": "Scan of (record ID)",
  "admin.records.record_editor.the_id_of_the_record":
    "The ID of the record this file is a scan or recording of, if any.",
  "admin.records.record_editor.open_the_item_this_is": "Open the item this is a scan of",
  "admin.records.record_editor.person_family_or_organization": "Person, family or organization",
  "admin.records.record_editor.latitude": "Latitude",
  "admin.records.record_editor.decimal_degrees_such_as_29": "Decimal degrees, such as 29.46.",
  "admin.records.record_editor.longitude": "Longitude",
  "admin.records.record_editor.decimal_degrees_such_as_95": "Decimal degrees, such as -95.05.",
  "admin.records.record_editor.show_all_fields": "Show all fields",
  "admin.records.record_editor.this_record_is_published_when":
    "This record is published. When you save, your changes appear on the public site straight away.",
  "admin.records.record_editor.save_as_a_draft": "Save as a draft",
  "admin.records.record_editor.save_and_update_the_public": "Save and update the public site",
  "admin.records.record_editor.save_changes": "Save changes",
  "admin.records.record_editor.discard_changes": "Discard changes",
  "admin.records.record_editor.working": "Working…",
  "admin.records.record_editor.duplicate_this_record": "Duplicate this record",
  "admin.records.record_editor.a_new_draft_with_the":
    "A new draft with the same fields, without identifiers or files.",
  "admin.records.record_editor.delete_this_record": "Delete this record",
  "admin.records.record_editor.a_published_record_must_be":
    "A published record must be unpublished first.",
  "admin.records.record_editor.delete_this_record_2": "Delete this record?",
  "admin.records.record_editor.it_disappears_from_the_catalog":
    "It disappears from the catalog. Its history is kept, but only a system manager can see it.",
  // A record that holds ID numbers, deleted with them (S-717).
  "admin.records.record_editor.delete_with_numbers_title": "Delete it with its ID numbers?",
  "admin.records.record_editor.delete_with_numbers_confirm": "Delete it and its numbers",
  "admin.records.record_editor.delete_with_numbers_lead":
    "This record holds ID numbers. They go with it, and are free for other records meanwhile. Restoring it from the Deleted list gives them back, if no other record has taken one.",
  // A record with scans or files, asked about before it is deleted (S-929).
  "records.delete_files.title": "Delete its files too?",
  "records.delete_files.has":
    "This record has {scans} scan(s) or recording(s), with {files} file(s):",
  "records.delete_files.own": "This record holds {files} file(s):",
  "records.delete_files.more": "And {count} more.",
  "records.delete_files.hidden":
    "{count} of them are ones you can't see. Nothing is deleted unless you may delete them all.",
  "records.delete_files.if_deleted":
    "Delete the files too: every scan and file goes with the record. Restoring it from Deleted records brings them all back, still tied to it.",
  "records.delete_files.if_kept":
    "Keep the files: each scan stays in the catalog with its files, no longer tied to this record. Restoring the record later doesn't tie them back.",
  "records.delete_files.cannot_keep": "Its files can't be kept without it.",
  "records.delete_files.delete": "Delete the files too",
  "records.delete_files.keep": "Keep the files",
  "records.delete_files.changed":
    "Its scans or files changed while you were deciding, so nothing was deleted. This is what it has now.",
  "records.delete_files.done_deleted":
    "The record was deleted with its {scans} scan(s) and {files} file(s). Restoring it from Deleted records brings them all back.",
  "records.delete_files.done_kept":
    "The record was deleted. Its {scans} scan(s) stayed in the catalog, with their files.",
  "admin.records.record_editor.add_many_records_below_this": "Add many records below this one",
  "admin.records.record_editor.the_finding_aid_this_unit_was":
    "The finding aid this unit was imported from marked it staff-only. Its title, dates, names, identifiers and links are in ordinary fields, which the public site shows once it is published: read it through before publishing.",
  "admin.records.record_editor.a_unit_above_this_one_was":
    "A unit above this one was marked staff-only in the finding aid it was imported from, and nobody has confirmed reading it yet. This unit can't be published until that one has been published once, with the confirmation.",
  "admin.records.record_editor.published_but_no_public_site_shows":
    "Published, but no public site shows it yet: its template has no Dublin Core mapping that fits it.",
  "admin.records.record_editor.sent_for_review": "Sent for review.",
  "admin.records.record_editor.returned_to_draft": "Returned to draft.",
  "admin.records.record_editor.published_it_is_on_the_public":
    "Published. It is on the public site now.",
  "admin.records.record_editor.unpublished_it_is_off_the_public":
    "Unpublished. It is off the public sites now.",
  "admin.records.record_editor.the_record_couldn_t_be_loaded":
    "The record couldn't be loaded. {problem}",
  "admin.records.record_editor.this_record_lives_on_what": "This record lives on {what}.",
  "admin.records.record_editor.this_screen_couldn_t_be_loaded":
    "This screen couldn't be loaded. {problem}",
  "admin.records.record_editor.item_records": "Item records",
  "admin.records.record_editor.no_type": "No type",
  "admin.records.record_editor.the_fields_couldn_t_be_checked":
    "The fields couldn't be checked. {problem}",
  "admin.records.record_editor.not_saved_yet_fix_the_problems":
    "Not saved yet: fix the problems marked beside the fields.",
  "admin.records.record_editor.saved_as_a_draft": "Saved as a draft.",
  "admin.records.record_editor.saved_the_public_site_shows_the":
    "Saved. The public site shows the change now.",
  "admin.records.record_editor.saved": "Saved.",
  "admin.records.record_editor.id_numbers_n": "ID numbers ({n})",
  "admin.records.record_editor.not_saved_changes_to_this_published":
    "Not saved: changes to this published record are reviewed before they are published.",
  "admin.records.record_editor.not_saved_fix_the_problems_marked":
    "Not saved: fix the problems marked beside the fields.",
  "admin.records.record_editor.not_saved_problem": "Not saved. {problem}",
  "admin.records.record_editor.proposed_for_review_the_published_record":
    "Proposed for review. The published record stays as it is until someone who may publish approves your change. You can withdraw it on the Review page.",
  "admin.records.record_editor.a_change_of_this_record_is":
    "A change of this record is already waiting for review. Withdraw it on the Review page, or wait until it is decided, then propose this one.",
  "admin.records.record_editor.showing_the_latest_saved_version_your":
    "Showing the latest saved version. Your changes were discarded.",
  "admin.records.record_editor.can_t_publish_yet": "Can't publish yet:",
  "admin.records.record_editor.which_didn_t_work": "{which} didn't work:",
  "admin.records.record_editor.this_is_a_new_draft_copied":
    "This is a new draft copied from the saved record, without its identifiers or files.",
  "admin.records.record_editor.the_record_was_deleted": "The record was deleted.",
  "admin.records.record_editor.not_deleted_found": "Not deleted: {found}",
  "admin.records.record_editor.not_deleted_problem": "Not deleted. {problem}",
  "admin.records.record_editor.new_record": "New record",
  "admin.records.record_editor.version_version": "Version {version}",
  "admin.records.record_editor.staff_only_unit_you_will_be":
    "{STAFF_ONLY_UNIT} You will be asked to confirm that you have read it when you publish it.",
  "admin.records.record_editor.staff_only_unit_someone_who_may":
    "{STAFF_ONLY_UNIT} Someone who may publish has to confirm that they have read it first.",
  "admin.records.record_editor.i_have_read_it_publish": "I have read it. Publish",
  "admin.records.record_editor.don_t_publish": "Don't publish",
  "admin.records.record_editor.what_someone_who_may_change_templates":
    "{what} Someone who may change templates can fix this under Settings, Templates.",
  "admin.records.record_editor.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.records.record_editor.stay_on_this_record": "Stay on this record",
  "admin.records.record_editor.propose_this_change": "Propose this change",
  "admin.records.record_editor.not_now": "Not now",
  "admin.records.record_editor.someone_else_changed_this_record_since":
    "Someone else changed this record since you opened it{what}. Nothing was overwritten, and your changes here are not saved.",
  "admin.records.record_editor.showing_every_field_the_screen_form":
    "Showing every field. The {screen} form shows {fields, number} of them.",
  "admin.records.record_editor.showing_the_screen_form_other_fields":
    "Showing the {screen} form. Other fields keep their values.",
  "admin.records.record_editor.show_the_screen_form": "Show the {screen} form",
  "admin.records.record_editor.delete_the_record": "Delete the record",
  "admin.records.record_editor.restored_the_record_is_now_at":
    "Restored. The record is now at version {version}.",
  // Caption changes of a public recording waiting for approval (S-523).
  "admin.records.track_holds.title": "Caption changes waiting for approval",
  "admin.records.track_holds.lead":
    "Captions, subtitles, descriptions and chapters changed on published recordings. The public site keeps showing the ones it has until a change is approved.",
  "admin.records.track_holds.more":
    "More changes are waiting than this page shows. Decide these first.",
  "admin.records.track_holds.kind_captions": "captions",
  "admin.records.track_holds.kind_subtitles": "subtitles",
  "admin.records.track_holds.kind_descriptions": "audio descriptions",
  "admin.records.track_holds.kind_chapters": "chapters",
  "admin.records.track_holds.track": "{kind} “{label}”",
  "admin.records.track_holds.track_in": "{kind} “{label}” ({language})",
  "admin.records.track_holds.asked_add": "Add {track} to {file}. Asked {when}.",
  "admin.records.track_holds.asked_replace": "Change {track} on {file}. Asked {when}.",
  "admin.records.track_holds.asked_remove": "Remove {track} from {file}. Asked {when}.",
  "admin.records.track_holds.show_words": "Show the proposed words",
  "admin.records.track_holds.hide_words": "Hide the proposed words",
  "admin.records.track_holds.proposed_words": "Proposed words",
  "admin.records.track_holds.approve": "Approve",
  "admin.records.track_holds.reject": "Reject",
  "admin.records.track_holds.withdraw": "Take back",
  "admin.records.track_holds.approve_named": "Approve {track}",
  "admin.records.track_holds.reject_named": "Reject {track}",
  "admin.records.track_holds.withdraw_named": "Take back {track}",
  "admin.records.track_holds.done_approve":
    "Approved: {track}. The public site shows the change now.",
  "admin.records.track_holds.done_reject": "Rejected: {track}. The public site stays as it was.",
  "admin.records.track_holds.done_withdraw":
    "Taken back: {track}. The public site stays as it was.",
  "admin.records.track_holds.someone_decides":
    "Someone who may publish this record approves or rejects it.",
  "admin.records.track_holds.not_permitted":
    "You don't have permission to approve or reject this change.",
  "admin.records.track_holds.not_waiting":
    "This is no longer waiting: it was decided, or its recording is gone.",
  "admin.records.track_holds.held_add":
    "{label} is waiting for approval. The public site shows it once it is approved.",
  "admin.records.track_holds.held_remove":
    "Removing {label} is waiting for approval. The public site shows it until then.",
  "admin.people.audit.track_asked_add":
    "Added {track} to a recording on {record}, held for approval",
  "admin.people.audit.track_asked_replace":
    "Changed {track} of a recording on {record}, held for approval",
  "admin.people.audit.track_asked_remove":
    "Asked to remove {track} of a recording on {record}, held for approval",
  "admin.people.audit.track_approved": "Approved the change of {track} of a recording on {record}",
  "admin.people.audit.track_rejected": "Rejected the change of {track} of a recording on {record}",
  "admin.people.audit.track_withdrawn":
    "Took back the change of {track} of a recording on {record}",
  "admin.people.audit.track_closed":
    "Closed the waiting change of {track}: the recording was taken off {record}",
  "admin.people.audit.saved": "Saved",
  "admin.people.audit.deleted": "Deleted",
  "admin.people.audit.sent_for_review": "Sent for review",
  "admin.people.audit.returned_to_draft": "Returned to draft",
  "admin.people.audit.published": "Published",
  "admin.people.audit.unpublished": "Unpublished",
  "admin.people.audit.invited": "Invited",
  "admin.people.audit.disabled_the_account_of": "Disabled the account of",
  "admin.people.audit.enabled_the_account_of": "Enabled the account of",
  "admin.people.audit.gave_a_role_to": "Gave a role to",
  "admin.people.audit.removed_a_role_from": "Removed a role from",
  "admin.people.audit.reset_two_step_sign_in_of": "Reset two-step sign-in of",
  "admin.people.audit.sent_a_password_reset_link_to": "Sent a password reset link to",
  "admin.people.audit.signed_out_everywhere": "Signed out everywhere:",
  "admin.people.audit.made_a_system_manager": "Made a system manager:",
  "admin.people.audit.installed_oculus": "Installed Oculus",
  "admin.people.audit.went_back_to_oculus": "Went back to Oculus",
  "admin.people.audit.moved_removed_files_to_the_trash": "Moved removed files to the trash:",
  "admin.people.audit.deleted_removed_files_from_the_trash":
    "Deleted removed files from the trash:",
  "admin.people.audit.put_files_back_from_the_trash": "Put files back from the trash:",
  "admin.people.audit.the_identifier_type": "the identifier type",
  "admin.people.audit.the_term": "the term",
  "admin.people.audit.the_site": "the site",
  "admin.people.audit.the_storage_levels": "the storage levels",
  "admin.people.audit.the_storage_location": "the storage location",
  "admin.people.audit.the_dublin_core_mapping_of_template": "the Dublin Core mapping of template",
  "admin.people.audit.the_system_settings": "the System settings",
  "admin.people.audit.the_theme": "the theme",
  "admin.people.audit.the_theme_settings_of_the_site": "the theme settings of the site",
  "admin.people.audit.the_container_profile": "the container profile",
  "admin.people.audit.the_relationship_type": "the relationship type",
  "admin.people.audit.the_pack": "the pack",
  "admin.people.audit.offered_to_share": "Offered to share",
  "admin.people.audit.accepted_the_share_of": "Accepted the share of",
  "admin.people.audit.declined_the_share_of": "Declined the share of",
  "admin.people.audit.withdrew_the_share_of": "Withdrew the share of",
  "admin.people.audit.removed_the_share_of": "Removed the share of",
  "admin.people.audit.ended_the_share_record_deleted_of": "Ended the share (record deleted) of",
  "admin.people.audit.ended_the_share_record_moved_of": "Ended the share (record moved) of",
  "admin.people.audit.opened_to_the_public": "Opened to the public:",
  "admin.people.audit.asked_visitors_for_the_password_on": "Asked visitors for the password on",
  "admin.people.audit.closed_to_the_public": "Closed to the public:",
  "admin.people.audit.set_the_password_of": "Set the password of",
  "admin.people.audit.removed_the_password_of": "Removed the password of",
  "admin.people.audit.typed_a_wrong_password_for": "Typed a wrong password for",
  "admin.people.audit.entered_the_password_of": "Entered the password of",
  "admin.people.audit.a_deleted_record": "a deleted record",
  "admin.people.audit.a_file": "a file",
  "admin.people.audit.added_file_to_record_held_for": "Added {file} to {record}, held for approval",
  "admin.people.audit.asked_to_remove_file_from_record":
    "Asked to remove {file} from {record}, held for approval",
  "admin.people.audit.approved_adding_file_to_record": "Approved adding {file} to {record}",
  "admin.people.audit.approved_removing_file_from_record": "Approved removing {file} from {record}",
  "admin.people.audit.rejected_adding_file_to_record": "Rejected adding {file} to {record}",
  "admin.people.audit.rejected_removing_file_from_record_it":
    "Rejected removing {file} from {record}: it stays",
  "admin.people.audit.took_back_adding_file_to_record": "Took back adding {file} to {record}",
  "admin.people.audit.took_back_removing_file_from_record":
    "Took back removing {file} from {record}",
  "admin.people.audit.addition": "addition",
  "admin.people.audit.removal": "removal",
  "admin.people.audit.closed_the_waiting_what_of_file":
    "Closed the waiting {what} of {file}: the record was deleted",
  "admin.people.audit.changed_the_held_file_file_on": "Changed the held file {file} on {record}",
  "admin.people.audit.the_kind_entry_what": "the {kind} “{entry}”{what}",
  "admin.people.audit.added": "Added",
  "admin.people.audit.changed": "Changed",
  "admin.people.audit.installed": "Installed",
  "admin.people.audit.installed_a_new_version_of": "Installed a new version of",
  "admin.people.audit.set": "Set",
  "admin.people.audit.asked_for_every_file_to_be":
    "Asked for every file to be scanned for viruses again ({n, plural, one {# file} other {# files}})",
  "admin.people.audit.and_files_number_other_what_with":
    "and {files, plural, one {# other} other {# others}} with the same contents",
  "admin.people.audit.file_name_on_title_others": "“{fileName}” on {title}{others}",
  "admin.people.audit.a_deed_file": "a deed file",
  "admin.people.audit.a_site_logo": "a site logo",
  "admin.people.audit.a_file_since_removed": "a file since removed",
  "admin.people.audit.released_file_from_quarantine_to_be":
    "Released {file} from quarantine, to be scanned again",
  "admin.people.audit.something": "something",
  "admin.people.audit.quarantined_file_the_virus_scanner_found":
    "Quarantined {file}: the virus scanner found {signature}",
  "admin.people.audit.the_role_entry": "the role “{entry}”",
  "admin.people.audit.deleted_role_which_nobody_held": "Deleted {role}, which nobody held",
  "admin.people.audit.n_grants_of_it": "{grants, plural, one {# grant} other {# grants}} of it",
  "admin.people.audit.another_role": "another role",
  "admin.people.audit.the_role_moved_to": "the role {movedTo}",
  "admin.people.audit.deleted_role_moved_moved_to_what": "Deleted {role}; moved {moved} to {what}",
  "admin.people.audit.nobody_held_it": "nobody held it",
  "admin.people.audit.held_through_n_grants":
    "held through {grants, plural, one {# grant} other {# grants}}",
  "admin.people.audit.made": "Made",
  "admin.people.audit.sent_to_the_donor": "sent to the donor",
  "admin.people.audit.not_needed": "not needed",
  "admin.people.audit.an_accession": "an accession",
  "admin.people.audit.accession_number": "accession {number}",
  "admin.people.audit.signed_on_signed_on": "signed on {signedOn}",
  "admin.people.audit.no_day_now": "no day now",
  "admin.people.audit.changed_the_signing_day_of_the":
    "Changed the signing day of the deed of gift for {number} ({day})",
  "admin.people.audit.it_was_from": "it was {from}",
  "admin.people.audit.marked_the_deed_of_gift_for":
    "Marked the deed of gift for {number} {to}{what}",
  "admin.people.audit.a_site": "a site",
  "admin.people.audit.none": "none",
  "admin.people.audit.changed_the_rights_choices_of_site":
    "Changed the rights choices of {site}: {what} hidden",
  "admin.people.audit.showed": "Showed",
  "admin.people.audit.hid": "Hid",
  "admin.people.audit.what_powered_by_oculus_in_the":
    "{what} “Powered by Oculus” in the footer of {site}",
  "admin.people.audit.on": "on",
  "admin.people.audit.off": "off",
  "admin.people.audit.turned_advanced_design_what_for_site":
    "Turned Advanced design {what} for {site}",
  "admin.people.audit.set_the_public_access_of": "Set the public access of",
  "admin.people.audit.removed_a_file_from": "Removed a file from",
  "admin.people.audit.attached_a_file_to": "Attached a file to",
  "admin.people.audit.what_title_kb_kb": "{what} {title} ({kb} KB)",
  "admin.people.audit.ending_hint": "(ending {hint})",
  "admin.people.audit.a_location": "a location",
  "admin.people.audit.moved_title_to_what": "Moved {title} to {what}",
  "admin.people.audit.saved_number_version_version":
    "{version, plural, one {Added} other {Saved}} {number} (version {version})",
  "admin.people.audit.removed_a_deed_scan_from": "Removed a deed scan from",
  "admin.people.audit.attached_a_deed_scan_to": "Attached a deed scan to",
  "admin.people.audit.what_number_kb_kb": "{what} {number} ({kb} KB)",
  "admin.people.audit.another_site": "another site",
  "admin.people.audit.with_target_site_id": "with {targetSiteId}",
  "admin.people.audit.a_shared_item": "a shared item",
  "admin.people.audit.kind_n_files_mb_mb":
    "{kind} {n, plural, one {# file} other {# files}} ({mb} MB)",
  "admin.people.audit.reset_two_step_sign_in_for":
    "Reset two-step sign-in for everyone after the secret key was lost: {n, plural, one {# set-up} other {# set-ups}} revoked",
  "admin.people.audit.turned_automatic_updates_on": "Turned automatic updates on",
  "admin.people.audit.turned_automatic_updates_off": "Turned automatic updates off",
  "admin.people.audit.sent_a_test_message_from_check": "Sent a test message from Check my setup",
  "admin.people.audit.changed_backups_the_schedule_or_a":
    "Changed backups (the schedule, or a backup asked for)",
  "admin.people.audit.made_a_download_link_for_a": "Made a download link for a backup ({mb} MB)",
  "admin.people.audit.downloaded_a_backup_mb_mb": "Downloaded a backup ({mb} MB)",
  "admin.people.audit.downloaded_and_checked_oculus_version_which":
    "Downloaded and checked Oculus {version}, which changes the database: it waits for the command on the server",
  "admin.people.audit.an_automatic_update_to_oculus_version":
    "An automatic update to Oculus {version} failed",
  "admin.people.audit.a_development_build": "a development build",
  "admin.people.audit.label_version_from_before": "{label} {version} (from {before})",
  "admin.people.audit.a_record": "a record",
  "admin.people.audit.version_version": "version {version}",
  "admin.people.audit.since_deleted": "since deleted",
  "admin.people.audit.changed_changed_fields": "Changed: {changedFields}",
  "admin.people.audit.reason_reason": "Reason: {reason}",
  "admin.people.audit.changed_changes": "Changed: {changes}",
  "admin.people.audit.it_allowed": "It allowed",
  "admin.people.audit.it_allows": "It allows",
  "admin.people.audit.track_added": "Added {track} to a recording on {record}",
  "admin.people.audit.track_changed": "Changed {track} of a recording on {record}",
  "admin.people.audit.track_removed": "Removed {track} of a recording on {record}",
  "admin.people.audit.track_removed_with_file":
    "Removed {track}, with its file, of a recording on {record}",
  "admin.people.types.site_manager": "Site manager",
  "admin.people.types.cataloger": "Cataloger",
  "admin.people.types.reviewer": "Reviewer",
  "admin.people.types.scanner": "Scanner",
  "admin.people.types.donor_relations": "Donor relations",
  "admin.people.types.see_records": "See records",
  "admin.people.types.add_records": "Add records",
  "admin.people.types.edit_records": "Edit records",
  "admin.people.types.delete_records": "Delete records",
  "admin.people.types.see_old_versions": "See old versions",
  "admin.people.types.publish": "Publish",
  "admin.people.types.attach_scans": "Attach scans",
  "admin.people.types.see_donor_details": "See donor details",
  "admin.people.types.edit_donor_details": "Edit donor details",
  "admin.people.types.see_amounts_of_money_dues_gifts":
    "See amounts of money (dues, gifts, pledges)",
  "admin.people.types.record_amounts_of_money": "Record amounts of money",
  "admin.people.types.see_reading_room_researchers": "See reading-room researchers",
  "admin.people.types.register_researchers_and_their_visits":
    "Register researchers and their visits",
  "admin.people.types.see_the_nagpra_mark_and_marked": "See the NAGPRA mark and marked records",
  "admin.people.types.mark_records_as_possibly_nagpra_related":
    "Mark records as possibly NAGPRA-related",
  "admin.people.types.site_settings": "Site settings",
  "admin.people.types.manage_the_site_s_people": "Manage the site's people",
  "admin.people.invite_problem.that_person_is_already_in_this":
    "That person is already in this organization.",
  "admin.people.invite_problem.that_isn_t_an_email_address":
    "That isn't an email address Oculus accepts.",
  "admin.people.invite_problem.only_system_managers_can_invite_people":
    "Only system managers can invite people.",
  "admin.people.invite_problem.the_email_couldn_t_be_sent":
    "The email couldn't be sent, so the invitation was withdrawn. Try again.",
  "admin.people.invite_problem.oculus_can_t_send_email_yet":
    "Oculus can't send email yet, so nobody can be invited.",
  "admin.people.invite_problem.a_newer_invitation_to_that_address":
    "A newer invitation to that address was sent meanwhile; that one works.",
  "admin.people.audit.key.sync_key_made": "Made a sync key",
  "admin.people.audit.key.sync_key_revoked": "Revoked a sync key",
  "admin.people.audit.key.api_key_made": "Made an API key",
  "admin.people.audit.key.api_key_revoked": "Revoked an API key",
  "admin.people.audit.named_key.sync_key_made": "Made the sync key “{name}”",
  "admin.people.audit.named_key.sync_key_revoked": "Revoked the sync key “{name}”",
  "admin.people.audit.named_key.api_key_made": "Made the API key “{name}”",
  "admin.people.audit.named_key.api_key_revoked": "Revoked the API key “{name}”",
  "admin.records.recording_player.link_to_this_moment": "Link to this moment",
  "admin.records.recording_player.close_the_player": "Close the player",
  "admin.records.recording_player.chapters": "Chapters",
  "admin.records.recording_player.no_captions_yet_a_transcript":
    "No captions yet: a transcript shows here once captions are added.",
  "admin.records.recording_player.transcript": "Transcript",
  "admin.records.recording_player.search_the_transcript": "Search the transcript",
  "admin.records.recording_player.captions_subtitles_and_chapters":
    "Captions, subtitles and chapters",
  "admin.records.recording_player.none_yet": "None yet.",
  "admin.records.recording_player.remove": "Remove",
  "admin.records.recording_player.kind": "Kind",
  "admin.records.recording_player.language": "Language",
  "admin.records.recording_player.a_language_tag_such_as":
    "A language tag, such as en, es or es-MX.",
  "admin.records.recording_player.label": "Label",
  "admin.records.recording_player.or_type_or_paste_them": "Or type or paste them",
  "admin.records.recording_player.webvtt_a_webvtt_line_then":
    "WebVTT: a WEBVTT line, then each line's times (00:01.000 --> 00:04.000) and its words.",
  "admin.records.recording_player.add": "Add",
  "admin.records.recording_player.captions": "Captions",
  "admin.records.recording_player.subtitles": "Subtitles",
  "admin.records.recording_player.audio_descriptions": "Audio descriptions",
  "admin.records.recording_player.copied_a_link_to_clock_link": "Copied a link to {clock}: {link}",
  "admin.records.recording_player.a_link_to_clock_link": "A link to {clock}: {link}",
  "admin.records.recording_player.playing_file": "Playing {file}",
  "admin.records.recording_player.the_captions_couldn_t_be_loaded":
    "The captions couldn't be loaded. {problem}",
  "admin.records.recording_player.shown_number_of_lines_number_lines":
    "{shown, number} of {lines, number} lines.",
  "admin.records.recording_player.that_file_is_larger_than_captions":
    "That file is larger than captions may be (512 KB).",
  "admin.records.recording_player.added_label": "Added {label}.",
  "admin.records.recording_player.nothing_was_added_problem": "Nothing was added. {problem}",
  "admin.records.recording_player.removed_track": "Removed {track}.",
  "admin.records.recording_player.track_wasn_t_removed_problem":
    "{track} wasn't removed. {problem}",
  "admin.records.recording_player.remove_label": "Remove {label}",
  "admin.records.recording_player.a_web_vtt_vtt_or_sub": "A WebVTT (.vtt) or SubRip (.srt) file",
  "admin.records.recording_player.n_chapters":
    "{count, plural, one {# chapter} other {# chapters}}",
  "admin.records.recording_player.n_lines": "{count, plural, one {# line} other {# lines}}",
  "admin.records.review_queue.waiting_for_review": "Waiting for review",
  "admin.records.review_queue.records_someone_has_sent_for":
    "Records someone has sent for review. Open one, check it, then publish it or return it to draft.",
  "admin.records.review_queue.loading_the_records_waiting_for":
    "Loading the records waiting for review…",
  "admin.records.review_queue.only_people_who_may_publish":
    "Only people who may publish see this list. Your records are under Item records.",
  "admin.records.review_queue.load_the_list_again": "Load the list again",
  "admin.records.review_queue.nothing_is_waiting_for_review": "Nothing is waiting for review.",
  "admin.records.review_queue.title": "Title",
  "admin.records.review_queue.kind": "Kind",
  "admin.records.review_queue.site": "Site",
  "admin.records.review_queue.last_changed": "Last changed",
  "admin.records.review_queue.pages": "Pages",
  "admin.records.review_queue.previous_page": "Previous page",
  "admin.records.review_queue.next_page": "Next page",
  "admin.records.review_queue.n2_files_were_added_after_it":
    "{n, plural, one {# file was added after it was sent for review: check it before publishing.} other {{n2} files were added after it was sent for review: check them before publishing.}}",
  "admin.records.review_queue.no_site": "No site",
  "admin.records.review_queue.another_site": "Another site",
  "admin.records.review_queue.the_list_couldn_t_be_loaded":
    "The list couldn't be loaded. {problem}",
  "admin.records.review_queue.records_waiting_for_review_page_pages":
    "Records waiting for review, page {pages, number}",
  "admin.records.rights_guide.what_do_these_mean": "What do these mean?",
  "admin.records.rights_guide.of_choice": "of {choice}",
  "admin.records.rights_guide.full_definition_span_opens_in_a":
    "Full definition{span} (opens in a new tab)",
  "admin.records.rights_guide.creative_commons": "Creative Commons",
  "admin.records.model.millimetres_mm": "millimetres (mm)",
  "admin.records.model.centimetres_cm": "centimetres (cm)",
  "admin.records.model.metres_m": "metres (m)",
  "admin.records.model.inches_in": "inches (in.)",
  "admin.records.model.feet_ft": "feet (ft)",
  "admin.records.model.grams_g": "grams (g)",
  "admin.records.model.kilograms_kg": "kilograms (kg)",
  "admin.records.model.ounces_oz": "ounces (oz)",
  "admin.records.model.pounds_lb": "pounds (lb)",
  "admin.records.model.millilitres_ml": "millilitres (ml)",
  "admin.records.model.litres_l": "litres (l)",
  "admin.records.model.object": "Object",
  "admin.records.model.archival_unit_fonds_series_file": "Archival unit (fonds, series, file …)",
  "admin.records.model.scan_or_recording": "Scan or recording",
  "admin.records.model.person_family_or_organization": "Person, family or organization",
  "admin.records.model.place": "Place",
  "admin.records.model.event": "Event",
  "admin.records.model.draft": "Draft",
  "admin.records.model.ready_for_review": "Ready for review",
  "admin.records.model.published": "Published",
  "admin.records.model.withdrawn": "Withdrawn",
  "admin.records.model.title": "Title",
  "admin.records.model.site": "Site",
  "admin.records.model.template": "Template",
  "admin.records.model.record_type": "Record type",
  "admin.records.model.status": "Status",
  "admin.records.model.level": "Level",
  "admin.records.model.filed_under": "Filed under",
  "admin.records.model.file_type": "File type",
  "admin.records.model.scan_of": "Scan of",
  "admin.records.model.map_position": "Map position",
  "admin.records.model.id_numbers_name": "ID numbers ({name})",
  "admin.records.model.name": "Name",
  "admin.records.model.link_uri": "Link (URI)",
  "admin.records.model.vocabulary": "Vocabulary",
  "admin.records.model.web_address": "Web address",
  "admin.records.model.note": "Note",
  "admin.records.model.record_id": "Record ID",
  "admin.records.model.relationship_type_its_key": "Relationship type (its key)",
  "admin.records.model.role_for_example_photographer": "Role (for example photographer)",
  "admin.records.model.date_of_the_link": "Date of the link",
  "admin.records.model.size": "Size",
  "admin.records.model.second_size_optional": "Second size (optional)",
  "admin.records.model.third_size_optional": "Third size (optional)",
  "admin.records.model.unit": "Unit",
  "admin.records.model.amount": "Amount",
  "admin.records.model.currency_three_letters_such_as_usd": "Currency (three letters, such as USD)",
  "admin.records.model.hours": "Hours",
  "admin.records.model.minutes": "Minutes",
  "admin.records.model.seconds": "Seconds",
  "admin.records.model.latitude_90_to_90": "Latitude (-90 to 90)",
  "admin.records.model.longitude_180_to_180": "Longitude (-180 to 180)",
  "admin.records.model.send_for_review": "Send for review",
  "admin.records.model.return_to_draft": "Return to draft",
  "admin.records.model.publish": "Publish",
  "admin.records.model.unpublish": "Unpublish",
  "admin.records.model.this_organization_reviews_records_before_they":
    "This organization reviews records before they are published: send it for review first.",
  "admin.records.model.saved": "Saved",
  "admin.records.model.deleted": "Deleted",
  "admin.records.model.restored_after_deletion": "Restored after deletion",
  "admin.records.model.sent_for_review": "Sent for review",
  "admin.records.model.returned_to_draft": "Returned to draft",
  "admin.records.model.unpublished": "Unpublished",
  "admin.records.model.kind": "Kind",
  "admin.records.model.number_type": "Number type",
  "admin.records.model.number": "Number",
  "admin.records.capture_queue.this_browser_couldn_t_keep_it": "This browser couldn't keep it.",
  "admin.records.capture_queue.this_browser_couldn_t_send_it": "this browser couldn't send it.",
  "admin.records.capture_queue.the_server_didn_t_take_this":
    "The server didn't take this draft: {why}",
  "admin.records.capture_queue.its_record_couldn_t_be_made": "Its record couldn't be made: {why}",
  "admin.records.capture_queue.its_record_was_made_but_the":
    "Its record was made, but the photo wasn't taken: {why}",
  "admin.records.capture_queue.its_new_draft_was_deleted_before":
    "its new draft was deleted before it was sent.",
  "admin.records.rights_choices.cc_code_4_0_name": "CC {code} 4.0: {name}",
  "admin.records.rights_choices.only_for_work_the_organization_owns":
    "Only for work the organization owns the rights to.",
  "admin.records.rights_choices.in_copyright": "In Copyright",
  "admin.records.rights_choices.still_under_copyright_the_public_needs":
    "Still under copyright. The public needs permission from the rights-holder to reuse it beyond what the law allows.",
  "admin.records.rights_choices.in_copyright_eu_orphan_work": "In Copyright - EU Orphan Work",
  "admin.records.rights_choices.a_european_union_legal_status_for":
    "A European Union legal status for in-copyright works whose rights-holders can't be found. Rarely used outside the EU.",
  "admin.records.rights_choices.in_copyright_educational_use_permitted":
    "In Copyright - Educational Use Permitted",
  "admin.records.rights_choices.under_copyright_but_the_rights_holder":
    "Under copyright, but the rights-holder allows educational use without asking. Other uses need permission.",
  "admin.records.rights_choices.in_copyright_non_commercial_use_permitted":
    "In Copyright - Non-Commercial Use Permitted",
  "admin.records.rights_choices.under_copyright_but_the_rights_holder_2":
    "Under copyright, but the rights-holder allows non-commercial use without asking. Commercial use needs permission.",
  "admin.records.rights_choices.in_copyright_rights_holder_s_unlocatable":
    "In Copyright - Rights-holder(s) Unlocatable or Unidentifiable",
  "admin.records.rights_choices.under_copyright_but_after_a_real":
    "Under copyright, but after a real search the rights-holder couldn't be found or identified.",
  "admin.records.rights_choices.no_copyright_contractual_restrictions":
    "No Copyright - Contractual Restrictions",
  "admin.records.rights_choices.not_under_copyright_but_an_agreement":
    "Not under copyright, but an agreement (for example with the donor) limits how it may be used.",
  "admin.records.rights_choices.no_copyright_non_commercial_use_only":
    "No Copyright - Non-Commercial Use Only",
  "admin.records.rights_choices.not_under_copyright_but_because_of":
    "Not under copyright, but because of an agreement it was digitized under, only non-commercial use is allowed.",
  "admin.records.rights_choices.no_copyright_other_known_legal_restrictions":
    "No Copyright - Other Known Legal Restrictions",
  "admin.records.rights_choices.not_under_copyright_but_another_law":
    "Not under copyright, but another law limits its use (for example privacy or cultural heritage protection).",
  "admin.records.rights_choices.no_copyright_united_states": "No Copyright - United States",
  "admin.records.rights_choices.in_the_public_domain_in_the":
    "In the public domain in the United States (for example published before 1930, or a federal government work). Anyone may reuse it in the US.",
  "admin.records.rights_choices.copyright_not_evaluated": "Copyright Not Evaluated",
  "admin.records.rights_choices.nobody_has_checked_the_copyright_yet":
    "Nobody has checked the copyright yet. A safe choice while cataloging; change it once it has been looked into.",
  "admin.records.rights_choices.copyright_undetermined": "Copyright Undetermined",
  "admin.records.rights_choices.it_was_looked_into_but_the":
    "It was looked into, but the copyright status couldn't be worked out (for example a missing date or creator).",
  "admin.records.rights_choices.no_known_copyright": "No Known Copyright",
  "admin.records.rights_choices.probably_free_of_copyright_but_that":
    "Probably free of copyright, but that couldn't be proved for certain.",
  "admin.records.rights_choices.attribution": "Attribution",
  "admin.records.rights_choices.anyone_may_reuse_adapt_and_share":
    "Anyone may reuse, adapt and share it, even commercially, as long as they credit the creator.",
  "admin.records.rights_choices.like_cc_by_and_anything_made":
    "Like CC BY, and anything made from it must be shared under the same license.",
  "admin.records.rights_choices.anyone_may_share_it_unchanged_even":
    "Anyone may share it unchanged, even commercially, with credit; no adapted versions.",
  "admin.records.rights_choices.anyone_may_reuse_and_adapt_it":
    "Anyone may reuse and adapt it for non-commercial purposes, with credit.",
  "admin.records.rights_choices.non_commercial_reuse_and_adaptation_with":
    "Non-commercial reuse and adaptation with credit, and adapted versions under the same license.",
  "admin.records.rights_choices.the_most_restrictive_cc_license_share":
    "The most restrictive CC license: share it unchanged, with credit, for non-commercial purposes only.",
  "admin.records.rights_choices.cc0_1_0_public_domain_dedication":
    "CC0 1.0: Public Domain Dedication",
  "admin.records.rights_choices.the_rights_holder_gives_up_all":
    "The rights-holder gives up all rights: anyone may use it for anything, no credit needed.",
  "admin.records.rights_choices.public_domain_mark_1_0": "Public Domain Mark 1.0",
  "admin.records.rights_choices.marks_a_work_as_free_of":
    "Marks a work as free of known copyright everywhere in the world, such as very old works.",
  "admin.records.rights_choices.choose_what_the_public_may_do":
    "Choose what the public may do with this record's content. Not sure yet? Choose Copyright Not Evaluated (CNE).",
  "admin.records.rights_choices.none_chosen": "None chosen",
  "admin.records.rights_choices.other_current": "Other: {current}",
  "admin.records.rights_choices.known_hidden_on_this_site": "{known} (hidden on this site)",
  "admin.records.add_file.untitled_file": "Untitled file",
  "admin.records.add_file.the_file_s_scan_record_couldn":
    "The file's scan record couldn't be made: {problem}",
  "admin.records.photo_metadata.title_title": "title “{title}”",
  "admin.records.photo_metadata.date_date": "date {date}",
  "admin.records.photo_metadata.caption_what": "caption “{what}”",
  "admin.records.photo_metadata.keywords_keywords_what": "keywords {keywords}{what}",
  "admin.records.photo_metadata.creator_creators": "creator {creators}",
  "admin.records.photo_metadata.from_the_file_parts": "From the file: {parts}.",
  "admin.records.photo_metadata.value_h": "{value} h",
  "admin.records.photo_metadata.value_min": "{value} min",
  "admin.records.photo_metadata.to_fixed_mbit_s": "{toFixed} Mbit/s",
  "admin.records.photo_metadata.bit_rate_kbit_s": "{bitRate} kbit/s",
  "admin.records.photo_metadata.a_browser_can_t_play_this":
    "A browser can't play this file as it is: convert it first (to MP4 with H.264 video and AAC sound, or to MP3 for sound only). It is still stored as it is.",
  "admin.records.ead_import.level.fonds": "{count, plural, one {# fonds} other {# fonds}}",
  "admin.records.ead_import.level.series": "{count, plural, one {# series} other {# series}}",
  "admin.records.ead_import.level.collection":
    "{count, plural, one {# collection} other {# collections}}",
  "admin.records.ead_import.level.file": "{count, plural, one {# file} other {# files}}",
  "admin.records.ead_import.level.item": "{count, plural, one {# item} other {# items}}",
  "admin.records.ead_import.level.none": "none",
  "admin.reports.reports.reports": "Reports",
  "admin.reports.reports.saved_reports": "Saved reports",
  "admin.reports.reports.loading": "Loading…",
  "admin.reports.reports.none_yet_build_one_below": "None yet. Build one below and save it.",
  "admin.reports.reports.yours": " · yours",
  "admin.reports.reports.yours_shared": " · yours, shared",
  "admin.reports.reports.organizations": " · for the whole organization",
  "admin.reports.reports.keep_for_organization": "Keep it for the whole organization",
  "admin.reports.reports.keep_for_organization_help":
    "All staff who can view records see it, on every site. Those who manage the templates can change or delete it.",
  "admin.reports.reports.saved_for_organization": "Saved for the whole organization.",
  "admin.reports.reports.shared_with_you": " · shared with you",
  "admin.reports.reports.build_a_report": "Build a report",
  "admin.reports.reports.records_of_the_type": "Records of the type",
  "admin.reports.reports.choose_a_record_type": "Choose a record type",
  "admin.reports.reports.each_row_is": "Each row is",
  "admin.reports.reports.columns": "Columns",
  "admin.reports.reports.only_events_where": "Only events where",
  "admin.reports.reports.only_records_where": "Only records where",
  "admin.reports.reports.column": "Column",
  "admin.reports.reports.test": "Test",
  "admin.reports.reports.value": "Value",
  "admin.reports.reports.add_a_filter": "Add a filter",
  "admin.reports.reports.sort_by": "Sort by",
  "admin.reports.reports.order": "Order",
  "admin.reports.reports.count_by": "Count by",
  "admin.reports.reports.working": "Working…",
  "admin.reports.reports.run_the_report": "Run the report",
  "admin.reports.reports.download_as_csv": "Download as CSV",
  "admin.reports.reports.download_as_pdf": "Download as PDF",
  "admin.reports.reports.keep_it": "Keep it",
  "admin.reports.reports.name": "Name",
  "admin.reports.reports.others_it_is_shared_with":
    "Others it is shared with see its columns and filters, and each sees only the records they may see. Saved from another site, it is shared with that site instead.",
  "admin.reports.reports.save_changes": "Save changes",
  "admin.reports.reports.save_the_report": "Save the report",
  "admin.reports.reports.save_as_a_new_report": "Save as a new report",
  "admin.reports.reports.not_every_record_is_shown":
    "Not every record is shown: the report reads at most 10,000 records and shows at most 5,000 rows. Narrow it with a filter.",
  "admin.reports.reports.counts": "Counts",
  "admin.reports.reports.empty": "(empty)",
  "admin.reports.reports.is": "is",
  "admin.reports.reports.is_not": "is not",
  "admin.reports.reports.contains": "contains",
  "admin.reports.reports.is_empty": "is empty",
  "admin.reports.reports.is_not_empty": "is not empty",
  "admin.reports.reports.from_date": "from (date)",
  "admin.reports.reports.to_date": "to (date)",
  "admin.reports.reports.title": "Title",
  "admin.reports.reports.status": "Status",
  "admin.reports.reports.last_changed": "Last changed",
  "admin.reports.reports.event": "Event",
  "admin.reports.reports.event_day": "Event day",
  "admin.reports.reports.event_by": "Event by",
  "admin.reports.reports.outcome": "Outcome",
  "admin.reports.reports.accession_number": "Accession number",
  "admin.reports.reports.received": "Received",
  "admin.reports.reports.method": "Method",
  "admin.reports.reports.source": "Source",
  "admin.reports.reports.materials": "Materials",
  "admin.reports.reports.deed_of_gift": "Deed of gift",
  "admin.reports.reports.deed_signed": "Deed signed",
  "admin.reports.reports.records": "Records",
  "admin.reports.reports.restrictions": "Restrictions",
  "admin.reports.reports.note": "Note",
  "admin.reports.reports.donor": "Donor",
  "admin.reports.reports.accessions": "Accessions",
  "admin.reports.reports.last_received": "Last received",
  "admin.reports.reports.contact_details_saved": "Contact details saved",
  "admin.reports.reports.loan_number": "Loan number",
  "admin.reports.reports.direction": "Direction",
  "admin.reports.reports.lender_or_borrower": "Lender or borrower",
  "admin.reports.reports.begins": "Begins",
  "admin.reports.reports.due_back": "Due back",
  "admin.reports.reports.agreement": "Agreement",
  "admin.reports.reports.where_it_stands": "Where it stands",
  "admin.reports.reports.purpose": "Purpose",
  "admin.reports.reports.items": "Items",
  "admin.reports.reports.valuation": "Valuation",
  "admin.reports.reports.insurance": "Insurance",
  "admin.reports.reports.container": "Container",
  "admin.reports.reports.kind": "Kind",
  "admin.reports.reports.number": "Number",
  "admin.reports.reports.barcode": "Barcode",
  "admin.reports.reports.where": "Where",
  "admin.reports.reports.profile": "Profile",
  "admin.reports.reports.assessed": "Assessed",
  "admin.reports.reports.assessed_on": "Assessed on",
  "admin.reports.reports.assessed_by": "Assessed by",
  "admin.reports.reports.condition": "Condition",
  "admin.reports.reports.priority": "Priority",
  "admin.reports.reports.processing": "Processing",
  "admin.reports.reports.research_value": "Research value",
  "admin.reports.reports.linear_feet": "Linear feet",
  "admin.reports.reports.member": "Member",
  "admin.reports.reports.level": "Level",
  "admin.reports.reports.dues": "Dues",
  "admin.reports.reports.joined": "Joined",
  "admin.reports.reports.renewed": "Renewed",
  "admin.reports.reports.ends": "Ends",
  "admin.reports.reports.saved_and_shared_with_site_name":
    "Saved, and shared with {siteName}'s staff.",
  "admin.reports.reports.saved_for_you_only": "Saved for you only.",
  "admin.reports.reports.lists_of_site_name_s_records":
    "Lists of {siteName}'s records with the columns you choose, to read, download or keep.",
  "admin.reports.reports.open_name": "Open {name}",
  "admin.reports.reports.delete_name": "Delete {name}",
  "admin.reports.reports.report_opened": "Report: {opened}",
  "admin.reports.reports.filter_value": "Filter {value}",
  "admin.reports.reports.remove_filter_value": "Remove filter {value}",
  "admin.reports.reports.no_sorting": "No sorting",
  "admin.reports.reports.a_to_z_oldest_first": "A to Z, oldest first",
  "admin.reports.reports.z_to_a_newest_first": "Z to A, newest first",
  "admin.reports.reports.no_counts": "No counts",
  "admin.reports.reports.share_with_site_name_s_staff": "Share with {siteName}'s staff",
  "admin.reports.reports.n_records": "{total, plural, one {# record} other {# records}}",
  "admin.screens.accept_invitation.this_link_can_t_be": "This link can't be used",
  "admin.screens.accept_invitation.go_to_sign_in": "Go to sign in",
  "admin.screens.accept_invitation.your_account_is_ready": "Your account is ready",
  "admin.screens.accept_invitation.your_account_is_made_sign":
    "Your account is made. Sign in with your email address and the password you just chose. You'll then set up two-step sign-in.",
  "admin.screens.accept_invitation.sign_in": "Sign in",
  "admin.screens.accept_invitation.you_ve_joined": "You've joined",
  "admin.screens.accept_invitation.you_ve_joined_the_organization":
    "You've joined the organization that invited you.",
  "admin.screens.accept_invitation.go_to_oculus": "Go to Oculus",
  "admin.screens.accept_invitation.you_already_have_an_account": "You already have an account",
  "admin.screens.accept_invitation.joining": "Joining…",
  "admin.screens.accept_invitation.join_with_my_account": "Join with my account",
  "admin.screens.accept_invitation.join_oculus": "Join Oculus",
  "admin.screens.accept_invitation.email": "Email",
  "admin.screens.accept_invitation.the_address_the_invitation_was":
    "The address the invitation was sent to.",
  "admin.screens.accept_invitation.your_name": "Your name",
  "admin.screens.accept_invitation.as_your_colleagues_will_see": "As your colleagues will see it.",
  "admin.screens.accept_invitation.password": "Password",
  "admin.screens.accept_invitation.at_least_8_characters_15":
    "At least 8 characters; 15 or more is better. A short sentence is easy to remember and hard to guess.",
  "admin.screens.accept_invitation.type_it_again": "Type it again",
  "admin.screens.accept_invitation.making_your_account": "Making your account…",
  "admin.screens.accept_invitation.make_my_account": "Make my account",
  "admin.screens.accept_invitation.i_already_have_an_oculus": "I already have an Oculus account",
  "admin.screens.accept_invitation.this_invitation_link_can_t_be":
    "This invitation link can't be used. Ask for a new one.",
  "admin.screens.accept_invitation.this_invitation_can_t_be_used":
    "This invitation can't be used with that email address. Check that you typed the address the invitation was sent to. If it's right, the link has been used or has expired: ask for a new one.",
  "admin.screens.accept_invitation.if_it_happens_again_your_account":
    "If it happens again, your account may already be made: try signing in with the password you chose.",
  "admin.screens.accept_invitation.sign_in_to_your_oculus_account":
    "Sign in to your Oculus account in this browser first, then open the invitation link from your email again.",
  "admin.screens.accept_invitation.type_your_email_address_your_name":
    "Type your email address, your name and a password.",
  "admin.screens.accept_invitation.the_two_passwords_aren_t_the":
    "The two passwords aren't the same. Type them again.",
  "admin.screens.accept_invitation.you_re_already_in_this_organization":
    "You're already in this organization. Sign in as usual.",
  "admin.screens.accept_invitation.dead_invitation_if_you_are_signed":
    "{DEAD_INVITATION} If you are signed in, check it is the account the invitation was sent to.",
  "admin.screens.accept_invitation.invitation_links_work_once_until_they":
    "Invitation links work once, until they expire, and only for the address they were sent to.",
  "admin.screens.accept_invitation.sign_in_to_finish_setting_it":
    "Sign in to finish setting it up.",
  "admin.screens.accept_invitation.your_account_now_works_in_one":
    "Your account now works in one more organization.",
  "admin.screens.accept_invitation.you_ve_joined_organization_name":
    "You've joined {organizationName}.",
  "admin.screens.accept_invitation.what_choose_it_from_the_organization":
    "{what} Choose it from the organization menu, or when you next sign in.",
  "admin.screens.accept_invitation.this_invitation_can_be_added_to":
    "This invitation can be added to the Oculus account you already have.",
  "admin.screens.accept_invitation.you_already_have_an_oculus_account":
    "You already have an Oculus account with that email address. If you're signed in to it in this browser, join with it now. If not:",
  "admin.screens.accept_invitation.you_ve_been_invited_to_catalog":
    "You've been invited to catalog, arrange and publish the collection. Make your account: then you'll set up two-step sign-in.",
  "admin.screens.move_to_authenticator.change_the_sign_in_rules": "Change the sign-in rules",
  "admin.screens.move_to_authenticator.sign_out": "Sign out",
  "admin.screens.move_to_authenticator.save_your_new_recovery_codes":
    "Save your new recovery codes",
  "admin.screens.move_to_authenticator.write_these_down_or_print":
    "Write these down or print them, and keep them somewhere safe, away from your password. Oculus can't show them again.",
  "admin.screens.move_to_authenticator.recovery_codes": "Recovery codes",
  "admin.screens.move_to_authenticator.continue_to_oculus": "Continue to Oculus",
  "admin.screens.move_to_authenticator.scan_the_code_with_your": "Scan the code with your app",
  "admin.screens.move_to_authenticator.qr_code_to_add_oculus":
    "QR code to add Oculus to your authenticator app",
  "admin.screens.move_to_authenticator.can_t_scan_it_type":
    "Can't scan it? Type this key into the app instead:",
  "admin.screens.move_to_authenticator.code_from_your_email_or":
    "Code from your email, or a recovery code",
  "admin.screens.move_to_authenticator.6_digit_code_from_the": "6-digit code from the app",
  "admin.screens.move_to_authenticator.checking": "Checking…",
  "admin.screens.move_to_authenticator.confirm": "Confirm",
  "admin.screens.move_to_authenticator.send_a_new_code": "Send a new code",
  "admin.screens.move_to_authenticator.set_up_an_authenticator_app": "Set up an authenticator app",
  "admin.screens.move_to_authenticator.use_an_authenticator_app": "Use an authenticator app",
  "admin.screens.move_to_authenticator.starting": "Starting…",
  "admin.screens.move_to_authenticator.start_setting_up": "Start setting up",
  "admin.screens.move_to_authenticator.two_step_sign_in": "Two-step sign-in",
  "two_step.wrong_codes":
    'Wrong codes were typed for your account {recent, plural, one {once} other {# times}} in the last 30 days, the last on {when}, by someone who had already given the right password. If that was you, choose "That was me" on the notification and it goes away. If it wasn\'t, choose a new password with "Forgot your password?" on the sign-in screen, and tell your system manager.',
  "admin.screens.move_to_authenticator.there_is_nothing_to_change":
    "There is nothing to change here: your two-step sign-in already uses an authenticator app, or your organization uses emailed codes only. To change it, ask a system manager to reset it.",
  "admin.screens.move_to_authenticator.your_organization_now_asks_everyone_to":
    "Your organization now asks everyone to sign in with a code from an authenticator app on their phone instead of an emailed code. Set it up now to go on; it takes a minute. Until you finish, your emailed codes keep working.",
  "admin.screens.move_to_authenticator.an_authenticator_app_on_your_phone":
    "An authenticator app on your phone is safer than emailed codes: someone who gets into your email can't use it to sign in as you. Once the app is set up, emailed codes stop working for your account, and you can't go back to them without a system manager's reset.",
  "admin.screens.move_to_authenticator.that_set_up_has_ended_start":
    "That set-up has ended. Start again to get a new QR code.",
  "admin.screens.move_to_authenticator.your_organization_doesn_t_use_authenticator":
    "Your organization doesn't use authenticator apps for two-step sign-in.",
  "admin.screens.move_to_authenticator.too_many_wrong_codes_sign_in":
    "Too many wrong codes. Sign in again.",
  "admin.screens.move_to_authenticator.your_session_has_ended_sign_in":
    "Your session has ended. Sign in again.",
  "admin.screens.move_to_authenticator.we_sent_a_code_to_sent":
    "We sent a code to {sentTo}. It works for 10 minutes. Nobody from your organization will ever ask you for it.",
  "admin.screens.move_to_authenticator.oculus_can_t_send_email_here":
    "Oculus can't send email here: type one of your recovery codes instead.",
  "admin.screens.move_to_authenticator.type_the_code_from_your_email":
    "Type the code from your email, or one of your recovery codes.",
  "admin.screens.move_to_authenticator.type_the_6_digit_code_your":
    "Type the 6-digit code your app shows now.",
  "admin.screens.move_to_authenticator.you_are_still_signed_in_problem":
    "You are still signed in: {problem}",
  "admin.screens.move_to_authenticator.you_are_signed_out": "You are signed out.",
  "admin.screens.move_to_authenticator.your_authenticator_app_is_set_up":
    "Your authenticator app is set up, and emailed codes no longer work for your account. Your old recovery codes stopped working too: if you lose your phone, each of these codes lets you sign in once instead. They are shown only now.",
  "admin.screens.move_to_authenticator.i_have_saved_these_codes_somewhere":
    "I have saved these codes somewhere safe",
  "admin.screens.move_to_authenticator.open_an_authenticator_app_on_your":
    "Open an authenticator app on your phone (for example Google Authenticator, Microsoft Authenticator or 2FAS), add an account, and scan this code. Then type the code we emailed you and the 6-digit code the app shows.",
  "admin.screens.move_to_authenticator.to_set_up_an_authenticator_app":
    "To set up an authenticator app",
  "admin.screens.set_up_from_account.save_your_recovery_codes": "Save your recovery codes",
  "admin.screens.set_up_from_account.write_these_down_or_print":
    "Write these down or print them, and keep them somewhere safe, away from your password. Oculus can't show them again.",
  "admin.screens.set_up_from_account.recovery_codes": "Recovery codes",
  "admin.screens.set_up_from_account.continue_to_oculus": "Continue to Oculus",
  "admin.screens.set_up_from_account.scan_the_code_with_your": "Scan the code with your app",
  "admin.screens.set_up_from_account.check_your_email": "Check your email",
  "admin.screens.set_up_from_account.qr_code_to_add_oculus":
    "QR code to add Oculus to your authenticator app",
  "admin.screens.set_up_from_account.can_t_scan_it_type":
    "Can't scan it? Type this key into the app instead:",
  "admin.screens.set_up_from_account.6_digit_code_from_the": "6-digit code from the app",
  "admin.screens.set_up_from_account.6_digit_code_from_your": "6-digit code from your email",
  "admin.screens.set_up_from_account.checking": "Checking…",
  "admin.screens.set_up_from_account.confirm": "Confirm",
  "admin.screens.set_up_from_account.send_a_new_code": "Send a new code",
  "admin.screens.set_up_from_account.set_up_two_step_sign": "Set up two-step sign-in",
  "admin.screens.set_up_from_account.how_would_you_like_to":
    "How would you like to get your codes?",
  "admin.screens.set_up_from_account.an_authenticator_app_on_my":
    "An authenticator app on my phone (safer)",
  "admin.screens.set_up_from_account.a_code_emailed_to_me": "A code emailed to me each time",
  "admin.screens.set_up_from_account.starting": "Starting…",
  "admin.screens.set_up_from_account.start_setting_up": "Start setting up",
  "admin.screens.set_up_from_account.your_organization_lets_you_sign_in":
    "Your organization lets you sign in with your password alone. A second step keeps your account safe even if someone learns your password: once it is set up, you sign in with your password and a code.",
  "admin.screens.set_up_from_account.that_set_up_has_ended_start":
    "That set-up has ended. Start again.",
  "admin.screens.set_up_from_account.your_organization_doesn_t_allow_that":
    "Your organization doesn't allow that way of signing in just now.",
  "admin.screens.set_up_from_account.too_many_wrong_codes_sign_in":
    "Too many wrong codes. Sign in again.",
  "admin.screens.set_up_from_account.your_session_has_ended_sign_in":
    "Your session has ended. Sign in again.",
  "admin.screens.set_up_from_account.type_the_6_digit_code_from":
    "Type the 6-digit code from your email.",
  "admin.screens.set_up_from_account.type_the_6_digit_code_your":
    "Type the 6-digit code your app shows now.",
  "admin.screens.set_up_from_account.two_step_sign_in_is_set":
    "Two-step sign-in is set up, and you were signed out everywhere else. If you lose your phone or can't get your email, each of these codes lets you sign in once instead. They are shown only now.",
  "admin.screens.set_up_from_account.i_have_saved_these_codes_somewhere":
    "I have saved these codes somewhere safe",
  "admin.screens.set_up_from_account.open_an_authenticator_app_on_your":
    "Open an authenticator app on your phone (for example Google Authenticator, Microsoft Authenticator or 2FAS), add an account, and scan this code. Then type the 6-digit code the app shows.",
  "admin.screens.set_up_from_account.we_sent_a_code_to_sent":
    "We sent a code to {sentTo}. It works for 10 minutes. Nobody from your organization will ever ask you for it.",
  "admin.screens.set_up_from_account.to_set_up_two_step_sign": "To set up two-step sign-in",
  "admin.screens.pending.sign_in_first_a_sign_in":
    "Sign in first. A sign-in waits 10 minutes for its code.",
  "admin.screens.pending.oculus_couldn_t_be_reached_try": "Oculus couldn't be reached. Try again.",
  "admin.sets.batch_panels.what_happened": "What happened",
  "admin.sets.batch_panels.change_a_field_across_the": "Change a field across the set",
  "admin.sets.batch_panels.each_record_is_saved_on":
    "Each record is saved on its own, as if you edited it, with its own version; records waiting for approval are sent for review. Nothing is saved until you look at the preview.",
  "admin.sets.batch_panels.field": "Field",
  "admin.sets.batch_panels.change": "Change",
  "admin.sets.batch_panels.find_exactly_as_written": "Find (the text as written)",
  "admin.sets.batch_panels.replace_with": "Replace with",
  "admin.sets.batch_panels.any_case": "Find it in any case (ship, Ship, SHIP)",
  "admin.sets.batch_panels.whole_words_only": "Whole words only (ship, not shipwreck)",
  "admin.sets.batch_panels.value": "Value",
  "admin.sets.batch_panels.the_value_is_json_for":
    "The value is JSON (for dates, terms, links and other structured fields)",
  "admin.sets.batch_panels.why_for_the_change_log": "Why (for the change log; optional)",
  "admin.sets.batch_panels.preview_the_change": "Preview the change",
  "admin.sets.batch_panels.save": "Save",
  "admin.sets.batch_panels.record": "Record",
  "admin.sets.batch_panels.before": "Before",
  "admin.sets.batch_panels.after": "After",
  "admin.sets.batch_panels.notes": "Notes",
  "admin.sets.batch_panels.no_change": "No change",
  "admin.sets.batch_panels.you_may_only_read_this": "You may only read this record. ",
  "admin.sets.batch_panels.previous_page": "Previous page",
  "admin.sets.batch_panels.next_page": "Next page",
  "admin.sets.batch_panels.putting_some_records_back_would":
    "Putting some records back would change what the public sees in this field.",
  "admin.sets.batch_panels.undo_anyway_and_publish_the":
    "Undo anyway, and publish the earlier values",
  "admin.sets.batch_panels.publish_or_withdraw_the_set": "Publish or withdraw the set",
  "admin.sets.batch_panels.each_record_goes_through_its":
    "Each record goes through its own publish or withdraw, with its checks. To undo, do the opposite to the same records.",
  "admin.sets.batch_panels.what_to_do": "What to do",
  "admin.sets.batch_panels.preview": "Preview",
  "admin.sets.batch_panels.now": "Now",
  "admin.sets.batch_panels.already_published": "Already published.",
  "admin.sets.batch_panels.not_published": "Not published.",
  "admin.sets.batch_panels.you_may_not_publish_or": "You may not publish or withdraw this record.",
  "admin.sets.batch_panels.not_now": "Not now",
  "admin.sets.batch_panels.set_it_to": "Set it to",
  "admin.sets.batch_panels.add_a_value_to_it_a": "Add a value to it (a list)",
  "admin.sets.batch_panels.replace_text_in_it": "Replace text in it",
  "admin.sets.batch_panels.clear_it": "Clear it",
  "admin.sets.batch_panels.saved": "Saved",
  "admin.sets.batch_panels.waiting_for_review": "Waiting for review",
  "admin.sets.batch_panels.already_so": "Already so",
  "admin.sets.batch_panels.published": "Published",
  "admin.sets.batch_panels.withdrawn": "Withdrawn",
  "admin.sets.batch_panels.put_back": "Put back",
  "admin.sets.batch_panels.not_saved": "Not saved",
  "admin.sets.batch_panels.choose_a_field": "Choose a field.",
  "admin.sets.batch_panels.the_value_isn_t_json_untick":
    "The value isn't JSON. Untick JSON to send it as text.",
  "admin.sets.batch_panels.preview_rows_number_of_the_total":
    "Preview: {rows, number} of the {total, number} records you may see, page {pages, number}",
  "admin.sets.batch_panels.save_title": "Save {title}",
  "admin.sets.batch_panels.save_the_n_ticked_records":
    "Save the {ticked, plural, one {# ticked record} other {# ticked records}}",
  "admin.sets.batch_panels.undo_this_batch_n_records":
    "Undo this batch ({undo, plural, one {# record} other {# records}})",
  "admin.sets.batch_panels.publish": "Publish",
  "admin.sets.batch_panels.withdraw": "Withdraw",
  "admin.sets.batch_panels.publish_them_on_the_public_sites": "Publish them on the public sites",
  "admin.sets.batch_panels.withdraw_them_from_the_public_sites":
    "Withdraw them from the public sites",
  "admin.sets.batch_panels.rows_number_of_the_total_number":
    "{rows, number} of the {total, number} records you may see, page {pages, number}",
  "admin.sets.batch_panels.this_puts_n_records_on_the":
    "This puts {ticked, plural, one {# record} other {# records}} on the public sites.",
  "admin.sets.batch_panels.this_takes_n_records_off_the":
    "This takes {ticked, plural, one {# record} other {# records}} off the public sites.",
  "admin.sets.batch_panels.yes_verb_them": "Yes, {verb} them",
  "admin.sets.batch_panels.verb_the_n_ticked_records":
    "{verb} the {ticked, plural, one {# ticked record} other {# ticked records}}",
  "admin.sets.sets.sets": "Sets",
  "admin.sets.sets.your_sets_and_those_shared": "Your sets and those shared with you",
  "admin.sets.sets.loading": "Loading…",
  "admin.sets.sets.no_sets_yet_make_one":
    "No sets yet. Make one below, or search the item list and keep the results as a set.",
  "admin.sets.sets.name": "Name",
  "admin.sets.sets.records": "Records",
  "admin.sets.sets.who_sees_it": "Who sees it",
  "admin.sets.sets.last_changed": "Last changed",
  "admin.sets.sets.yours_shared_with_this_site": "Yours, shared with this site's staff",
  "admin.sets.sets.yours_only": "Yours only",
  "admin.sets.sets.shared_with_you": "Shared with you",
  "admin.sets.sets.make_a_set": "Make a set",
  "admin.sets.sets.make_the_set": "Make the set",
  "admin.sets.sets.set_not_found": "Set not found",
  "admin.sets.sets.back_to_sets": "Back to sets",
  "admin.sets.sets.yours_only_2": "yours only",
  "admin.sets.sets.shared_with_you_2": "shared with you",
  "admin.sets.sets.n_records_were_deleted":
    "{count, plural, one {# record of this set was} other {# records of this set were}} deleted since.",
  "admin.sets.sets.saving_leaves_them_out":
    "Saving the set leaves them out for good, even if one is restored later.",
  "admin.sets.sets.to_change_it_open_it":
    "To change it, open it from the site where you see them all, or save a copy of what you see.",
  "admin.sets.sets.about_this_set": "About this set",
  "admin.sets.sets.description": "Description",
  "admin.sets.sets.those_it_is_shared_with":
    "Those it is shared with see its name, description and search as written, and each sees only the records they may see.",
  "admin.sets.sets.none_you_can_see_here": "None you can see here yet.",
  "admin.sets.sets.find_a_record_to_add": "Find a record to add",
  "admin.sets.sets.save_the_set": "Save the set",
  "admin.sets.sets.save_a_copy_for_yourself": "Save a copy for yourself",
  "admin.sets.sets.yes_delete_the_set": "Yes, delete the set",
  "admin.sets.sets.keep_it": "Keep it",
  "admin.sets.sets.delete_the_set": "Delete the set",
  "admin.sets.sets.deleting_a_set_leaves_its":
    "Deleting a set leaves its records as they are; only the list goes.",
  "admin.sets.sets.named_lists_of_site_name_s":
    "Named lists of {siteName}'s records, picked by hand or kept from a search, to work on together: edit a field across them, or publish or withdraw them.",
  "admin.sets.sets.name_copy": "{name} (copy)",
  "admin.sets.sets.n_records": "{set, plural, one {# record} other {# records}}",
  "admin.sets.sets.yours_shared_with_site_name_s": "yours, shared with {siteName}'s staff",
  "admin.sets.sets.kept_from_the_search_query": "kept from the search “{query}”",
  "admin.sets.sets.this_set_also_holds_n_records":
    "This set also holds {hidden, plural, one {# record} other {# records}} you can't see here (on another site, out of your reach, or deleted).",
  "admin.sets.sets.share_with_site_name_s_staff": "Share with {siteName}'s staff",
  "admin.sets.sets.take_title_out": "Take {title} out",
  "admin.sets.sets.add": "Add",
  "admin.sheets.boxes.day": "Day the records went in",
  "admin.sheets.boxes.intro":
    "Boxes and folders already in that place are used; others are made there. Write a box as its number (12), or its kind and number (Oversize box 3).",
  "admin.sheets.boxes.made": "Boxes and folders that would be made",
  "admin.sheets.boxes.needed": "Choose the place, then check again.",
  "admin.sheets.boxes.no_places":
    "There is no room or shelf to put boxes in yet. Add one under Storage first.",
  "admin.sheets.boxes.place": "Room, shelf or other place the boxes are in",
  "admin.sheets.boxes.title": "Boxes and folders",
  "admin.sheets.files.after_save": "Save the rows first; then add these files to their records.",
  "admin.sheets.files.choose": "Choose the files",
  "admin.sheets.files.choose_folder": "Choose their folder",
  "admin.sheets.files.found": "{found} of the {named} files named were found.",
  "admin.sheets.files.intro":
    "{count, plural, one {The spreadsheet names # file.} other {The spreadsheet names # files.}} Choose them, or the folder they are in: each goes to the record of its row.",
  "admin.sheets.files.missing": "Named, but not among the files you chose",
  "admin.sheets.files.no_template":
    "No template allows scans and recordings, so files can't be kept.",
  "admin.sheets.files.send":
    "{count, plural, one {Add # file to its record} other {Add # files to their records}}",
  "admin.sheets.files.sending": "Adding {name}…",
  "admin.sheets.files.sent":
    "{count, plural, one {# file was added.} other {# files were added.}}{had, plural, =0 {} one { # was on its record already.} other { # were on their records already.}}",
  "admin.sheets.files.title": "Files named in the spreadsheet",
  "admin.sheets.files.twice": "Two of the files you chose have this name, so neither is used",
  "admin.sheets.files.unused":
    "{count, plural, one {# file you chose isn't named in the spreadsheet and is left out.} other {# files you chose aren't named in the spreadsheet and are left out.}}",
  "admin.sheets.kind_update": "Each row updates a",
  "admin.sheets.mode": "What the rows do",
  "admin.sheets.mode.create": "Make new drafts",
  "admin.sheets.mode.update": "Update records already here",
  "admin.sheets.mode.update_help":
    "Each row changes the record that has its ID number. An empty cell leaves its field alone. You see every change before it is saved, and can undo the update afterwards.",
  "admin.sheets.not_permitted": "Your role on this site doesn't allow this.",
  "admin.sheets.past.left": "Not undone, or only in part",
  "admin.sheets.past.no": "Keep it",
  "admin.sheets.past.one":
    "{day}, {name}: {records, plural, one {# record} other {# records}}{undone, plural, =0 {} other {, # undone}}",
  "admin.sheets.past.public": "Undoing puts old values back into fields the public can see.",
  "admin.sheets.past.public_yes": "Put them back",
  "admin.sheets.past.sure": "Put these records back as they were before?",
  "admin.sheets.past.title": "Your updates from spreadsheets",
  "admin.sheets.past.undo": "Undo",
  "admin.sheets.past.undo_named": "Undo the update from {name}",
  "admin.sheets.past.yes": "Yes, undo it",
  "admin.sheets.saved.delete": "Delete “{name}”",
  "admin.sheets.saved.deleted": "“{name}” was deleted.",
  "admin.sheets.saved.done": "The columns are saved as “{name}”.",
  "admin.sheets.saved.help":
    "For the next spreadsheet like this one. Everyone who adds records on this site can use them. The same name again replaces them.",
  "admin.sheets.saved.missing":
    "Not used, as this spreadsheet or template doesn't have them: {columns}.",
  "admin.sheets.saved.name": "Save these columns as",
  "admin.sheets.saved.none": "None",
  "admin.sheets.saved.save": "Save the columns",
  "admin.sheets.saved.title": "Saved columns",
  "admin.sheets.saved.use": "Use saved columns",
  "admin.sheets.stale": "Something changed: check again before saving.",
  "admin.sheets.target.box": "Box",
  "admin.sheets.target.files": "File names (values between |)",
  "admin.sheets.target.folder": "Folder",
  "admin.sheets.target.number": "The record's ID number",
  "admin.sheets.troubled": "Rows to look at",
  "admin.sheets.update.becomes": "becomes",
  "admin.sheets.update.changes": "Changes",
  "admin.sheets.update.empty": "(empty)",
  "admin.sheets.update.more": "Show more ({left} left)",
  "admin.sheets.update.open": "Open the record",
  "admin.sheets.update.refused": "Rows that can't be used",
  "admin.sheets.update.save":
    "{count, plural, one {Save the changes to # record} other {Save the changes to # records}}",
  "admin.sheets.update.saved":
    "{saved, plural, one {# record was updated.} other {# records were updated.}}{proposed, plural, =0 {} one { # change waits for review.} other { # changes wait for review.}}{refused, plural, =0 {} one { # was refused.} other { # were refused.}}",
  "admin.sheets.update.saving": "Saving: {done} of {total}",
  "admin.sheets.update.summary":
    "{total, plural, one {# row} other {# rows}}: {update} would change a record, {same} would change nothing, {refused} can't be used.",
  "admin.sheets.update.troubled": "Records to look at",
  "admin.sheets.sheet_files.files_added_from_a_spreadsheet": "Files added from a spreadsheet",
  "admin.settings.api_keys.api_keys": "API keys",
  "admin.settings.api_keys.loading_keys": "Loading keys…",
  "admin.settings.api_keys.no_keys_yet": "No keys yet.",
  "admin.settings.api_keys.api_keys_newest_first": "API keys, newest first",
  "admin.settings.api_keys.for": "For",
  "admin.settings.api_keys.ends_in": "Ends in",
  "admin.settings.api_keys.limits": "Limits",
  "admin.settings.api_keys.made": "Made",
  "admin.settings.api_keys.state": "State",
  "admin.settings.api_keys.make_a_key": "Make a key",
  "admin.settings.api_keys.who_it_is_for": "Who it is for",
  "admin.settings.api_keys.its_limits": "Its limits",
  "admin.settings.api_keys.making": "Making…",
  "admin.settings.api_keys.make_the_key": "Make the key",
  "admin.settings.api_keys.to_make_or_revoke_api_keys": "To make or revoke API keys",
  "admin.settings.api_keys.x_oculus_api_key": "X-Oculus-Api-Key",
  "admin.settings.api_keys.a_key_lets_another_project_read":
    "A key lets another project read your public sites at its own limits instead of its address's. It reads nothing a visitor can't. Send it as the{name} header. On shared hosting in one-request mode keys are ignored.",
  "admin.settings.api_keys.the_keys_couldn_t_be_loaded": "The keys couldn't be loaded. {problem}",
  "admin.settings.api_keys.n_times_an_address":
    "{rateScale, plural, one {As an address} other {# times an address}}",
  "admin.settings.api_keys.revoke_the_key_for_name": "Revoke the key for {name}",
  "admin.settings.api_keys.revoked_revoked_at": "Revoked {revokedAt}",
  "admin.settings.api_keys.n_times_one_address":
    "{n, plural, one {As one address} other {# times one address}}",
  "admin.settings.api_keys.the_new_key_shown_this_once":
    "The new key, shown this once: {name}. Copy it now and give it only to the project it is for.",
  "admin.settings.backups.backups": "Backups",
  "admin.settings.backups.only_system_managers_can_set": "Only system managers can set up backups.",
  "admin.settings.backups.loading": "Loading…",
  "admin.settings.backups.a_backup_is_a_copy":
    "A backup is a copy of the whole database in one file (or, for a full backup, the database and every stored file), made on this server by the background job and kept in a private folder outside the public website. Keep copies somewhere other than this server too.",
  "admin.settings.backups.schedule": "Schedule",
  "admin.settings.backups.how_often": "How often",
  "admin.settings.backups.every_day": "Every day",
  "admin.settings.backups.every_week": "Every week",
  "admin.settings.backups.on": "On",
  "admin.settings.backups.time_zone": "Time zone",
  "admin.settings.backups.what_to_back_up": "What to back up",
  "admin.settings.backups.the_database_records_people_settings":
    "The database (records, people, settings)",
  "admin.settings.backups.everything_the_database_and_every":
    "Everything: the database and every stored file",
  "admin.settings.backups.a_full_backup_also_holds":
    "A full backup also holds every original, deed scan, thumbnail and zoom image, so it can be many gigabytes. It is refused when the disk would run short.",
  "admin.settings.backups.work_out_its_size_now": "Work out its size now",
  "admin.settings.backups.backups_to_keep_the_oldest": "Backups to keep (the oldest are deleted)",
  "admin.settings.backups.backups_are_off": "Backups are off.",
  "admin.settings.backups.save_the_schedule": "Save the schedule",
  "admin.settings.backups.back_up_now": "Back up now",
  "admin.settings.backups.a_backup_asked_for_is":
    "A backup asked for is waiting for the background job.",
  "admin.settings.backups.latest_backups": "Latest backups",
  "admin.settings.backups.no_backups_yet": "No backups yet.",
  "admin.settings.backups.started": "Started",
  "admin.settings.backups.why": "Why",
  "admin.settings.backups.result": "Result",
  "admin.settings.backups.download": "Download",
  "admin.settings.backups.asked_for": "Asked for",
  "admin.settings.backups.on_the_schedule": "On the schedule",
  "admin.settings.backups.stop": "Stop",
  "admin.settings.backups.this_page_fetches_the_parts":
    "This page fetches the parts one after another, in this browser (the link works only here). Where the browser allows it, you choose a folder once and every part is saved into it; otherwise each part is saved as a download, and the browser may ask once to allow several downloads. Keep this page open until it says all are saved.",
  "admin.settings.backups.a_backup_holds_every_private":
    "A backup holds every private record, donor detail and person's account. Keep it somewhere private, away from this server.",
  "admin.settings.backups.sunday": "Sunday",
  "admin.settings.backups.monday": "Monday",
  "admin.settings.backups.tuesday": "Tuesday",
  "admin.settings.backups.wednesday": "Wednesday",
  "admin.settings.backups.thursday": "Thursday",
  "admin.settings.backups.friday": "Friday",
  "admin.settings.backups.saturday": "Saturday",
  "admin.settings.backups.this_backup_is_too_large_to":
    "This backup is too large to download in parts this small on this server. Ask whoever runs the server to raise PHP's memory_limit, or copy the backup off the server directly.",
  "admin.settings.backups.no_connection_for_backups_is_set":
    "No connection for backups is set. Ask whoever runs the server to set OCULUS_BACKUP_DATABASE_URL to the database owner's connection (the one updates use).",
  "admin.settings.backups.this_server_has_no_postgre_sql":
    "This server has no PostgreSQL backup tools (pg_dump) as new as the database. Until it does, keep your host's own backups (on SiteGround: Site Tools › Security › Backups).",
  "admin.settings.backups.this_server_s_postgre_sql_backup":
    "This server's PostgreSQL backup tools are older than the database. Until newer ones are found, keep your host's own backups (on SiteGround: Site Tools › Security › Backups).",
  "admin.settings.backups.the_database_server_is_too_old":
    "The database server is too old to back up.",
  "admin.settings.backups.the_database_backup_tool_stopped_with":
    "The database backup tool stopped with an error.",
  "admin.settings.backups.the_backup_couldn_t_be_written":
    "The backup couldn't be written to the backup folder (is the disk full?).",
  "admin.settings.backups.a_backup_with_the_same_name":
    "A backup with the same name already existed.",
  "admin.settings.backups.the_backup_was_stopped_before_it":
    "The backup was stopped before it finished (the server stopped or restarted).",
  "admin.settings.backups.the_backup_was_stopped_because_it":
    "The backup was stopped because it lost touch with the database for several minutes, so a second backup could not start beside it.",
  "admin.settings.backups.the_backup_folder_must_be_a":
    "The backup folder must be a full path (OCULUS_BACKUP_DIR).",
  "admin.settings.backups.the_backup_folder_is_inside_a":
    "The backup folder is inside a folder the web server serves. Choose one outside public_html.",
  "admin.settings.backups.the_backup_folder_is_inside_the":
    "The backup folder is inside the stored files' folder. Choose another.",
  "admin.settings.backups.the_backup_folder_is_inside_oculus":
    "The backup folder is inside Oculus's own folder. Choose another.",
  "admin.settings.backups.the_backup_folder_is_a_link":
    "The backup folder is a link to another folder. Name the folder itself.",
  "admin.settings.backups.something_other_than_a_folder_is":
    "Something other than a folder is where the backup folder should be.",
  "admin.settings.backups.the_backup_folder_belongs_to_another":
    "The backup folder belongs to another account on the server.",
  "admin.settings.backups.others_on_the_server_can_read":
    "Others on the server can read or change the backup folder. Make it private (chmod 700).",
  "admin.settings.backups.another_oculus_install_on_this_account":
    "Another Oculus install on this account already uses this backup folder, and two installs sharing one would delete each other's backups. Give each install its own folder with OCULUS_BACKUP_DIR (a staging copy needs its own).",
  "admin.settings.backups.the_backup_folder_can_t_be": "The backup folder can't be made or read.",
  "admin.settings.backups.there_wasn_t_enough_free_space":
    "There wasn't enough free space on the disk for the backup.",
  "admin.settings.backups.the_backup_failed": "The backup failed.",
  "admin.settings.backups.stopped": "Stopped.",
  "admin.settings.backups.the_download_link_has_run_out":
    "The download link has run out. Make a new one to carry on.",
  "admin.settings.backups.this_part_has_been_started_three":
    "This part has been started three times already. Make a new link to carry on.",
  "admin.settings.backups.this_backup_has_been_deleted": "This backup has been deleted.",
  "admin.settings.backups.the_download_link_no_longer_works":
    "The download link no longer works in this browser. Make a new one to carry on.",
  "admin.settings.backups.the_backup_changed_on_the_server":
    "The backup changed on the server. Make a new link.",
  "admin.settings.backups.this_part_is_already_being_downloaded":
    "This part is already being downloaded in another tab.",
  "admin.settings.backups.value_kb": "{value} KB",
  "admin.settings.backups.to_fixed_mb": "{toFixed} MB",
  "admin.settings.backups.to_fixed_gb": "{toFixed} GB",
  "admin.settings.backups.running": "Running…",
  "admin.settings.backups.made_bytes": "Made, {bytes}",
  "admin.settings.backups.made_deleted_as_an_older_one": "Made; deleted as an older one",
  "admin.settings.backups.stopped_why": "Stopped. {why}",
  "admin.settings.backups.failed_why": "Failed. {why}",
  "admin.settings.backups.to_change_backups": "To change backups",
  "admin.settings.backups.someone_else_changed_the_schedule_meanwhile":
    "Someone else changed the schedule meanwhile. The page shows theirs now; make your change again.",
  "admin.settings.backups.saved_backups_run_on_this_schedule":
    "Saved. Backups run on this schedule.",
  "admin.settings.backups.saved_backups_are_off": "Saved. Backups are off.",
  "admin.settings.backups.asked_for_the_background_job_makes":
    "Asked for. The background job makes the backup within a few minutes; it appears below.",
  "admin.settings.backups.all_parts_number_parts_are_saved": "All {parts, number} parts are saved.",
  "admin.settings.backups.a_part_couldn_t_be_downloaded": "A part couldn't be downloaded.",
  "admin.settings.backups.code_parts_before_part_part_are":
    '{code} Parts before part {part} are saved; to carry on, choose "Carry on from part {part}".',
  "admin.settings.backups.download_link_made_start_it_within":
    "Download link made. Start it within 15 minutes; it then works for 6 hours, in this browser only. A part that stops halfway can be downloaded again (each part up to three times).",
  "admin.settings.backups.make_backups_on_a_schedule": "Make backups on a schedule",
  "admin.settings.backups.at_time_zone": "At ({timeZone})",
  "admin.settings.backups.not_enough_so_it_would_be": "not enough, so it would be refused.",
  "admin.settings.backups.the_backup_folder_s_disk_has":
    "The backup folder's disk has {freeBytes} free{what}",
  "admin.settings.backups.a_full_backup_now_would_be":
    "A full backup now would be {partial, plural, one {at least} other {about}} {bytes} ({files, plural, one {# stored file} other {# stored files}}).{what}",
  "admin.settings.backups.the_next_backup_is_due_next": "The next backup is due {next}.",
  "admin.settings.backups.what_backups_go_to_dir": "{what} Backups go to {dir}.",
  "admin.settings.backups.in_bytes_number_parts": "in {bytes, number} parts",
  "admin.settings.backups.this_backup_is_in_n_parts":
    "{count, plural, one {Download the backup:} other {This backup is in # parts. Keep them all together in one folder; npm run restore puts them back together}} (start before {expiresAt}; the link then works for 6 hours)",
  "admin.settings.backups.download_all_parts_number_parts": "Download all {parts, number} parts",
  "admin.settings.backups.carry_on_from_part_resume": "Carry on from part {resume}",
  "admin.settings.backups.downloading_done_of_parts_number_parts":
    "Downloading: {done} of {parts, number} parts saved.",
  "admin.settings.backups.or_one_part_at_a_time":
    "{count, plural, one {The download} other {Or one part at a time (# links)}}",
  "admin.settings.claude_settings.loading": "Loading…",
  "admin.settings.claude_settings.claude": "Claude",
  "admin.settings.claude_settings.claude_anthropic_s_ai_can":
    "Claude, Anthropic's AI, can help staff catalog records, attach files, publish, set up sites and build the public sites, and look into problems Oculus finds in itself. It only ever does what the person asking may do, and only what you allow below for that person. Changes wait for the person to press Confirm.",
  "admin.settings.claude_settings.when_claude_is_on_what":
    "When Claude is on, what it reads to help someone (records, staff-only fields and, if you allow it, donor details) is sent to Anthropic's service over an encrypted connection. Leave out \"Donors, accessions and deeds\" for anyone whose Claude shouldn't see donors.",
  "admin.settings.claude_settings.claude_is_on_for_this": "Claude is on for this organization",
  "admin.settings.claude_settings.model": "Model",
  "admin.settings.claude_settings.ask_the_person_first": "Ask the person first",
  "admin.settings.claude_settings.publishing_withdrawing_deleting_removing_files":
    "Publishing, withdrawing, deleting, removing files, uploads, site settings and public pages always ask first.",
  "admin.settings.claude_settings.anthropic_api_key": "Anthropic API key",
  "admin.settings.claude_settings.replace_the_api_key": "Replace the API key",
  "admin.settings.claude_settings.from_console_anthropic_com_it":
    "From console.anthropic.com. It is stored encrypted and never shown again.",
  "admin.settings.claude_settings.remove_the_stored_key_turns":
    "Remove the stored key (turns Claude off)",
  "admin.settings.claude_settings.claude_connector": "Claude connector",
  "admin.settings.claude_settings.lets_staff_connect_claude_s":
    "Lets staff connect Claude's own apps (claude.ai, the desktop and phone apps, Claude Code) to Oculus, each signing in with their Oculus account (\"Sign in with Oculus\"). It needs no API key: Claude works on each person's own Claude plan. The same levels below decide what it may do, and each person chooses read-only, changes, or everything when they connect.",
  "admin.settings.claude_settings.server_logs": "Claude can read the server's log files",
  "admin.settings.claude_settings.server_logs_help":
    "For system managers' connections only. When a page or a background job crashes, Claude can read the end of the server's page, job and update logs to find out why. It can't change them or open any other file, and passwords, keys, email and network addresses are blanked out first. Each time is listed under What Claude has done.",
  "admin.settings.claude_settings.staff_can_connect_claude_s":
    "Staff can connect Claude's apps to Oculus",
  "admin.settings.claude_settings.saved": "Saved.",
  "admin.settings.claude_settings.save_claude_settings": "Save Claude settings",
  "admin.settings.claude_settings.connected_claude_apps": "Connected Claude apps",
  "admin.settings.claude_settings.everyone_s_connections_disconnect_one":
    "Everyone's connections. Disconnect one and it stops at once. A password change, a disabled account or a removed membership also ends a person's connections.",
  "admin.settings.claude_settings.who_can_use_claude_and": "Who can use Claude, and for what",
  "admin.settings.claude_settings.nobody_can_use_claude_until":
    'Nobody can use Claude until you give them a level. "Whole system" lets Claude do everything that person may do themselves (for a system manager, System settings too). "Chosen sites" keeps it to those sites and the abilities you tick; it can always read records there.',
  "admin.settings.claude_settings.system_manager": " · system manager",
  "admin.settings.claude_settings.sites": "Sites",
  "admin.settings.claude_settings.what_claude_may_do_there":
    "What Claude may do there (besides reading)",
  "admin.settings.claude_settings.what_claude_has_done": "What Claude has done",
  "admin.settings.claude_settings.the_latest_50_actions_newest":
    "The latest 50 actions, newest first. Records and changes also show in each record's history.",
  "admin.settings.claude_settings.nothing_yet": "Nothing yet.",
  "admin.settings.claude_settings.when": "When",
  "admin.settings.claude_settings.for": "For",
  "admin.settings.claude_settings.what": "What",
  "admin.settings.claude_settings.confirmed": "Confirmed",
  "admin.settings.claude_settings.result": "Result",
  "admin.settings.claude_settings.not_needed": "not needed",
  "admin.settings.claude_settings.yes": "yes",
  "admin.settings.claude_settings.no": "no",
  "admin.settings.claude_settings.claude_opus_5_5_most_capable": "Claude Opus 5.5 (most capable)",
  "admin.settings.claude_settings.claude_sonnet_5_5_faster": "Claude Sonnet 5.5 (faster)",
  "admin.settings.claude_settings.claude_haiku_5_5_fastest": "Claude Haiku 5.5 (fastest)",
  "admin.settings.claude_settings.before_every_change_safest": "Before every change (safest)",
  "admin.settings.claude_settings.only_before_risky_changes": "Only before risky changes",
  "admin.settings.claude_settings.make_and_change_records": "Make and change records",
  "admin.settings.claude_settings.upload_and_attach_files": "Upload and attach files",
  "admin.settings.claude_settings.publish_and_withdraw": "Publish and withdraw",
  "admin.settings.claude_settings.delete_records": "Delete records",
  "admin.settings.claude_settings.donors_accessions_and_deeds": "Donors, accessions and deeds",
  "admin.settings.claude_settings.site_settings_design_and_public_pages":
    "Site settings, design and public pages",
  "admin.settings.claude_settings.people_s_roles_on_the_site": "People's roles on the site",
  "admin.settings.claude_settings.to_change_the_claude_settings": "To change the Claude settings",
  "admin.settings.claude_settings.add_an_api_key_before_turning":
    "Add an API key before turning Claude on.",
  "admin.settings.claude_settings.a_key_ending_in_hint_is":
    "A key ending in {hint} is stored (since {toLocaleDateString}). Leave this empty to keep it.",
  "admin.settings.claude_settings.in_claude_open_settings_connectors_add":
    "In Claude, open Settings › Connectors › Add custom connector and enter {name}. Leave the advanced settings empty. What Claude reads to help someone is sent to Anthropic under that person's own Claude account.",
  "admin.settings.claude_settings.to_change_display_name_s_claude":
    "To change {displayName}'s Claude level",
  "admin.settings.claude_settings.claude_level_for_display_name": "Claude level for {displayName}",
  "admin.settings.claude_settings.no_claude": "No Claude",
  "admin.settings.claude_settings.chosen_sites": "Chosen sites",
  "admin.settings.claude_settings.whole_system": "Whole system",
  "admin.settings.claude_settings.save_level_for_display_name": "Save level for {displayName}",
  "admin.settings.claude_settings.done": "done",
  "admin.settings.claude_settings.cancelled_by_the_person": "cancelled by the person",
  "admin.settings.claude_settings.refused_not_allowed": "refused: not allowed",
  "admin.settings.claude_settings.refused_no_such_tool": "refused: no such tool",
  "admin.settings.claude_settings.upload_failed": "upload failed",
  "admin.settings.custom_roles.besides_the_built_in_roles":
    "Besides the built-in roles, an organization can have its own: a name and the permissions it gives on a site. Site managers grant them like any other role.",
  "admin.settings.custom_roles.loading": "Loading…",
  "admin.settings.custom_roles.this_organization_has_no_roles":
    "This organization has no roles of its own yet.",
  "admin.settings.custom_roles.role": "Role",
  "admin.settings.custom_roles.permissions": "Permissions",
  "admin.settings.custom_roles.people": "People",
  "admin.settings.custom_roles.nobody": "Nobody",
  "admin.settings.custom_roles.back_to_the_custom_roles": "Back to the custom roles",
  "admin.settings.custom_roles.this_gives_people_more_than": "This gives people more than before:",
  "admin.settings.custom_roles.new_role": "New role",
  "admin.settings.custom_roles.nobody_holds_it": "nobody holds it",
  "admin.settings.custom_roles.key": "Key",
  "admin.settings.custom_roles.grants_and_the_change_log":
    "Grants and the change log name the role by this. It can't change later.",
  "admin.settings.custom_roles.name": "Name",
  "admin.settings.custom_roles.what_staff_see_such_as":
    "What staff see, such as Volunteer cataloger.",
  "admin.settings.custom_roles.description": "Description",
  "admin.settings.custom_roles.optional_who_the_role_is": "Optional. Who the role is for.",
  "admin.settings.custom_roles.permissions_on_the_site_where":
    "Permissions on the site where it is granted",
  "admin.settings.custom_roles.adding_editing_deleting_publishing_and":
    "Adding, editing, deleting, publishing and seeing old versions also need “See records”, and editing donor details needs “See donor details”. A role that manages the site's people may give only roles that manage no one and hold nothing its holder lacks, on whole sites (S-067). A role can't change system settings.",
  "admin.settings.custom_roles.saved": "Saved.",
  "admin.settings.custom_roles.someone_else_changed_this_role":
    "Someone else changed this role while you were editing.",
  "admin.settings.custom_roles.show_the_latest_version": "Show the latest version",
  "admin.settings.custom_roles.make_the_role": "Make the role",
  "admin.settings.custom_roles.save": "Save",
  "admin.settings.custom_roles.save_this_role": "Save this role?",
  "admin.settings.custom_roles.delete_this_role": "Delete this role",
  "admin.settings.custom_roles.people_hold_this_role_choose":
    "People hold this role. Choose the role they get instead; each grant moves on the same site, and the change log records it.",
  "admin.settings.custom_roles.move_its_holders_to": "Move its holders to",
  "admin.settings.custom_roles.choose_a_role": "Choose a role",
  "admin.settings.custom_roles.nobody_holds_this_role": "Nobody holds this role.",
  "admin.settings.custom_roles.delete_the_role": "Delete the role",
  "admin.settings.custom_roles.the_role_is_deleted_this":
    "The role is deleted. This can't be undone.",
  "admin.settings.custom_roles.custom_roles_of_organization_name":
    "Custom roles of {organizationName}",
  "admin.settings.custom_roles.new_custom_role": "New custom role",
  "admin.settings.custom_roles.there_is_no_role_with_that":
    "There is no role with that key in {organizationName}. {link}",
  "admin.settings.custom_roles.n_grants_of_this_role_verb":
    "{grants, plural, one {# grant} other {# grants}} of this role {verb}:",
  "admin.settings.custom_roles.to_save_this_role": "To save this role",
  "admin.settings.custom_roles.use_1_to_40_lower_case":
    "Use 1 to 40 lower case letters and underscores, starting with a letter.",
  "admin.settings.custom_roles.that_is_a_built_in_role": "That is a built-in role's name.",
  "admin.settings.custom_roles.n_grants": "{grants, plural, one {# grant} other {# grants}}",
  "admin.settings.custom_roles.key_key_what": "Key {key} · {what}",
  "admin.settings.custom_roles.asks_to_confirm": "(asks to confirm)",
  "admin.settings.custom_roles.your_changes_here_are_dropped": "(your changes here are dropped).",
  "admin.settings.custom_roles.save_it": "Save it",
  "admin.settings.custom_roles.change_what_their_holders_may_do":
    "change what their holders may do",
  "admin.settings.custom_roles.to_delete_this_role": "To delete this role",
  "admin.settings.custom_roles.delete_role": "Delete “{role}”?",
  "admin.settings.custom_roles.delete_it": "Delete it",
  "admin.settings.custom_roles.move_to_find": "move to {find}",
  "admin.settings.custom_roles.its_holders_move_to_find_then":
    "Its holders move to {find}, then the role is deleted. This can't be undone.",
  "admin.settings.dublin_core_editor.back_to_the_templates": "Back to the templates",
  "admin.settings.dublin_core_editor.loading": "Loading…",
  "admin.settings.dublin_core_editor.dublin_core_mapping": "Dublin Core mapping",
  "admin.settings.dublin_core_editor.public_sites_share_each_published":
    "Public sites share each published record's public fields as Dublin Core, so other catalogs and search engines can read them. Choose which field goes out as which term. The record's title always goes out as Title. Staff-only fields are never shared.",
  "admin.settings.dublin_core_editor.this_template_has_no_dublin":
    "This template has no Dublin Core mapping yet, so no public site shows its records, even published ones. Save a mapping to show them.",
  "admin.settings.dublin_core_editor.this_template_has_no_public":
    "This template has no public fields left. Remove the mapped fields and save, or make a field public in the template again. If its records need their rights to be published, make the rights field public again: a mapping without it can't be saved.",
  "admin.settings.dublin_core_editor.this_template_has_no_public_2":
    "This template has no public fields yet. Make a field public in the template first.",
  "admin.settings.dublin_core_editor.no_fields_are_mapped_yet": "No fields are mapped yet.",
  "admin.settings.dublin_core_editor.mapped_fields": "Mapped fields",
  "admin.settings.dublin_core_editor.remove": "Remove",
  "admin.settings.dublin_core_editor.fill_in_from_the_fields": "Fill in from the fields' standards",
  "admin.settings.dublin_core_editor.save": "Save",
  "admin.settings.dublin_core_editor.the_server_checks_the_mapping":
    "The server checks the mapping against the template before saving. If records using this template are published, the change shows on the public sites at once, and you're asked to confirm first.",
  "admin.settings.dublin_core_editor.someone_else_saved_this_mapping":
    "Someone else saved this mapping while you were editing. Your changes weren't saved.",
  "admin.settings.dublin_core_editor.load_the_latest_version": "Load the latest version",
  "admin.settings.dublin_core_editor.the_mapping_wasn_t_saved":
    "The mapping wasn't saved. These need fixing:",
  "admin.settings.dublin_core_editor.saved": "Saved.",
  "admin.settings.dublin_core_editor.leave_without_saving": "Leave without saving?",
  "admin.settings.dublin_core_editor.you_have_changes_to_this":
    "You have changes to this mapping that are not saved.",
  "admin.settings.dublin_core_editor.confirm_this_change": "Confirm this change",
  "admin.settings.dublin_core_editor.that_is_too_many_to":
    "That is too many to list one by one, so check the mapping itself before you save. If records are published or unpublished meanwhile, you will be asked again with the new number.",
  "admin.settings.dublin_core_editor.save_mapping": "Save mapping",
  "admin.settings.dublin_core_editor.back_to_the_template": "Back to the template",
  "admin.settings.dublin_core_editor.title": "Title",
  "admin.settings.dublin_core_editor.alternative_title": "Alternative title",
  "admin.settings.dublin_core_editor.creator": "Creator",
  "admin.settings.dublin_core_editor.contributor": "Contributor",
  "admin.settings.dublin_core_editor.publisher": "Publisher",
  "admin.settings.dublin_core_editor.date": "Date",
  "admin.settings.dublin_core_editor.date_created": "Date created",
  "admin.settings.dublin_core_editor.description": "Description",
  "admin.settings.dublin_core_editor.abstract": "Abstract",
  "admin.settings.dublin_core_editor.type": "Type",
  "admin.settings.dublin_core_editor.format": "Format",
  "admin.settings.dublin_core_editor.extent": "Extent",
  "admin.settings.dublin_core_editor.medium": "Medium",
  "admin.settings.dublin_core_editor.identifier": "Identifier",
  "admin.settings.dublin_core_editor.bibliographic_citation": "Bibliographic citation",
  "admin.settings.dublin_core_editor.source": "Source",
  "admin.settings.dublin_core_editor.language": "Language",
  "admin.settings.dublin_core_editor.relation": "Relation",
  "admin.settings.dublin_core_editor.is_part_of": "Is part of",
  "admin.settings.dublin_core_editor.has_part": "Has part",
  "admin.settings.dublin_core_editor.is_format_of": "Is format of",
  "admin.settings.dublin_core_editor.has_format": "Has format",
  "admin.settings.dublin_core_editor.replaces": "Replaces",
  "admin.settings.dublin_core_editor.is_replaced_by": "Is replaced by",
  "admin.settings.dublin_core_editor.coverage": "Coverage",
  "admin.settings.dublin_core_editor.spatial_coverage_places": "Spatial coverage (places)",
  "admin.settings.dublin_core_editor.temporal_coverage_periods": "Temporal coverage (periods)",
  "admin.settings.dublin_core_editor.subject": "Subject",
  "admin.settings.dublin_core_editor.rights": "Rights",
  "admin.settings.dublin_core_editor.access_rights": "Access rights",
  "admin.settings.dublin_core_editor.license": "License",
  "admin.settings.dublin_core_editor.rights_holder": "Rights holder",
  "admin.settings.dublin_core_editor.provenance": "Provenance",
  "admin.settings.dublin_core_editor.row_index_what_message": "Row {index}{what}: {message}",
  "admin.settings.dublin_core_editor.there_is_no_template_with_that":
    "There is no template with that key in {organizationName}. {link}",
  "admin.settings.dublin_core_editor.for_changes_to_what_the_public":
    "For changes to what the public sites show",
  "admin.settings.dublin_core_editor.not_in_this_template": "not in this template",
  "admin.settings.dublin_core_editor.staff_only_can_t_be_published":
    "staff only, can't be published",
  "admin.settings.dublin_core_editor.dublin_core_for_template_name":
    "Dublin Core for {templateName}",
  "admin.settings.dublin_core_editor.version_version": "Version {version}",
  "admin.settings.dublin_core_editor.row_index_field": "Row {index}: field",
  "admin.settings.dublin_core_editor.row_index_goes_out_as": "Row {index}: goes out as",
  "admin.settings.dublin_core_editor.remove_row_index": "Remove row {index}",
  "admin.settings.dublin_core_editor.map_a_field": "Map a field",
  "admin.settings.dublin_core_editor.the_public_sites_show_it_now":
    "The public sites show it now on {shownOn, plural, one {# published record} other {# published records}}.",
  "admin.settings.dublin_core_editor.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.settings.dublin_core_editor.stay_on_this_mapping": "Stay on this mapping",
  "admin.settings.dublin_core_editor.save_and_update_the_public_sites":
    "Save and update the public sites",
  "admin.settings.dublin_core_editor.this_change_shows_at_once_on":
    "This change shows at once on {publishedRecords} published {publishedRecords2, plural, one {record} other {records}} using this template.",
  "admin.settings.ead_settings.loading": "Loading…",
  "admin.settings.ead_settings.finding_aids_ead": "Finding aids (EAD)",
  "admin.settings.ead_settings.every_finding_aid_downloaded_as":
    "Every finding aid downloaded as EAD, by staff or from a public site, says who made it. Aggregators such as TARO ask for the two codes. Every box is optional: leave one empty to leave it out of the files.",
  "admin.settings.ead_settings.agency_code": "Agency code",
  "admin.settings.ead_settings.your_organization_s_iso_15511":
    "Your organization's ISO 15511 code (ISIL), such as US-TxAuHRH: a country or other prefix, a hyphen, then up to 11 letters, digits, colons or hyphens. In the United States it is US- and your MARC organization code from the Library of Congress.",
  "admin.settings.ead_settings.country_code": "Country code",
  "admin.settings.ead_settings.two_capital_letters_iso_3166":
    "Two capital letters (ISO 3166-1), such as US.",
  "admin.settings.ead_settings.organization_s_name_in_finding":
    "Organization's name in finding aids",
  "admin.settings.ead_settings.the_name_of_the_organization":
    "The name of the organization that publishes the finding aids, as the files should give it. Up to 200 characters.",
  "admin.settings.ead_settings.language_of_your_descriptions": "Language of your descriptions",
  "admin.settings.ead_settings.the_language_the_finding_aids":
    "The language the finding aids themselves are written in, not the language of the materials.",
  "admin.settings.ead_settings.language": "Language",
  "admin.settings.ead_settings.in_words_such_as_english":
    "In words, such as English. Needed if you give either code.",
  "admin.settings.ead_settings.language_code": "Language code",
  "admin.settings.ead_settings.three_lowercase_letters_iso_639":
    "Three lowercase letters (ISO 639-2), such as eng for English or spa for Spanish.",
  "admin.settings.ead_settings.script_code": "Script code",
  "admin.settings.ead_settings.four_letters_the_first_a":
    "Four letters, the first a capital (ISO 15924), such as Latn for the Latin alphabet.",
  "admin.settings.ead_settings.someone_else_changed_these_settings":
    "Someone else changed these settings while you were editing.",
  "admin.settings.ead_settings.load_their_version": "Load their version",
  "admin.settings.ead_settings.saved_finding_aids_downloaded_from":
    "Saved. Finding aids downloaded from now on use these.",
  "admin.settings.ead_settings.save_finding_aid_settings": "Save finding aid settings",
  "admin.settings.ead_settings.to_change_the_finding_aid_settings":
    "To change the finding aid settings",
  "admin.settings.ead_settings.for_organization_name_only": "For {organizationName} only.",
  "admin.settings.ead_settings.last_changed_on_day": "Last changed on {day}.",
  "admin.settings.file_cleanup.clean_up_removed_files": "Clean up removed files",
  "admin.settings.file_cleanup.only_system_managers_can_clean":
    "Only system managers can clean up removed files.",
  "admin.settings.file_cleanup.loading": "Loading…",
  "admin.settings.file_cleanup.when_a_file_is_removed":
    "When a file is removed from a record, its copy stays on the server's disk. Cleaning up frees that space in two steps, never for a file used since it was removed: a file removed at least 7 days ago goes to the trash, and a later step at least a day after that deletes it. An upload of the same file brings it back from the trash.",
  "admin.settings.file_cleanup.it_stopped_early_run_it":
    " It stopped early; run it again to go on.",
  "admin.settings.file_cleanup.removed_files_can_t_be": "Removed files can't be cleaned up.",
  "admin.settings.file_cleanup.what_is_waiting": "What is waiting",
  "admin.settings.file_cleanup.ready_to_move_to_the": "Ready to move to the trash",
  "admin.settings.file_cleanup.ready_to_delete_from_the": "Ready to delete from the trash",
  "admin.settings.file_cleanup.in_the_trash_waiting_for": "In the trash, waiting for their day",
  "admin.settings.file_cleanup.stuck_in_the_trash_left":
    "Stuck in the trash (left alone: ask someone to look at the server)",
  "admin.settings.file_cleanup.to_put_back_from_the": "To put back from the trash (in use again)",
  "admin.settings.file_cleanup.run_a_clean_up_step": "Run a clean-up step",
  "admin.settings.file_cleanup.nothing_can_be_cleaned_up": "Nothing can be cleaned up right now.",
  "admin.settings.file_cleanup.no_files_folder_is_set_up":
    "No files folder is set up on this server.",
  "admin.settings.file_cleanup.the_files_folder_hasn_t_been":
    "The files folder hasn't been set up for this database yet. Restart Oculus.",
  "admin.settings.file_cleanup.the_files_folder_belongs_to_another":
    "The files folder belongs to another Oculus install, so nothing is cleaned up.",
  "admin.settings.file_cleanup.another_database_is_using_the_files":
    "Another database is using the files folder, or this database was restored or copied. Nothing is cleaned up until someone on the server runs npm run files:adopt.",
  "admin.settings.file_cleanup.the_files_folder_names_another_database":
    "The files folder names another database. If this database server was upgraded (pg_upgrade) or moved, someone on the server stops every other Oculus using the folder and runs npm run files:adopt (it waits for three quiet hours); files removed before then are kept. If it is a copy of the database that uses the folder, leave it.",
  "admin.settings.file_cleanup.oculus_can_t_read_this_database":
    "Oculus can't read this database server's identity, so a copy restored elsewhere couldn't be told apart, and nothing is cleaned up. Ask whoever runs the database to let Oculus's role read it (EXECUTE on pg_control_system()).",
  "admin.settings.file_cleanup.something_else_is_working_on_the":
    "Something else is working on the files folder right now. Try again in a minute.",
  "admin.settings.file_cleanup.the_disk_the_files_folder_is":
    "The disk the files folder is on doesn't keep file times exactly enough to tell whether a file was used again, so nothing is cleaned up on it.",
  "admin.settings.file_cleanup.value_kb": "{value} KB",
  "admin.settings.file_cleanup.to_fixed_mb": "{toFixed} MB",
  "admin.settings.file_cleanup.to_fixed_gb": "{toFixed} GB",
  "admin.settings.file_cleanup.n_files_bytes":
    "{n, plural, one {# file} other {# files}} ({bytes})",
  "admin.settings.file_cleanup.to_clean_up_removed_files": "To clean up removed files",
  "admin.settings.file_cleanup.done_moved_to_the_trash_trashed":
    "Done. Moved to the trash: {trashed}. Deleted: {deleted}. Put back: {restored}.{what}",
  "admin.settings.file_scans.loading": "Loading…",
  "admin.settings.file_scans.virus_scanning": "Virus scanning",
  "admin.settings.file_scans.scanning_is_on_every_uploaded":
    "Scanning is on. Every uploaded file is scanned for viruses before anyone can download or open it.",
  "admin.settings.file_scans.after_the_scanner_s_virus":
    "After the scanner’s virus signatures are updated, scan every file again. Quarantined files stay quarantined.",
  "admin.settings.file_scans.scanning_was_turned_off_on":
    "Scanning was turned off on the server. Reload this page.",
  "admin.settings.file_scans.scan_every_file_again": "Scan every file again",
  "admin.settings.file_scans.scan_every_file_again_2": "Scan every file again?",
  "admin.settings.file_scans.every_file_of_this_organization":
    "Every file of this organization is scanned again, a few at a time. Clean files can still be downloaded and opened while they wait. A file now found to hold a virus is quarantined, and no one can open it after that. Files that couldn’t be scanned are tried again now.",
  "admin.settings.file_scans.scanning_is_off_uploaded_files":
    "Scanning is off: uploaded files are not scanned for viruses. Whoever runs Oculus can turn it on by installing ClamAV and setting OCULUS_CLAMD_SOCKET (or OCULUS_CLAMD_HOST).",
  "admin.settings.file_scans.quarantined_files": "Quarantined files",
  "admin.settings.file_scans.no_one_can_download_or":
    "No one can download or open these files. If the scanner flagged one by mistake (a false positive), you can release it: it is scanned again, and can be opened only if that scan finds it clean. Ask whoever runs the scanner to update its signatures first, or it will find the same thing again.",
  "admin.settings.file_scans.the_scanner_found_something_else":
    "The scanner found something else in this file since this page was loaded. Look at it again before releasing it.",
  "admin.settings.file_scans.this_file_isn_t_quarantined": "This file isn't quarantined any more.",
  "admin.settings.file_scans.this_file_is_larger_than":
    "This file is larger than the virus scanner takes, so it couldn’t be scanned again. It stays quarantined.",
  "admin.settings.file_scans.scanning_was_turned_off_on_2":
    "Scanning was turned off on the server, so the file can’t be scanned again. Reload this page.",
  "admin.settings.file_scans.no_file_is_quarantined": "No file is quarantined.",
  "admin.settings.file_scans.a_stored_file": "A stored file",
  "admin.settings.file_scans.release_this_file_from_quarantine":
    "Release this file from quarantine?",
  "admin.settings.file_scans.why_is_this_a_false": "Why is this a false positive?",
  "admin.settings.file_scans.for_example_the_scanner_s":
    "For example: the scanner's vendor confirmed it, or the file was checked another way.",
  "admin.settings.file_scans.name_a_deed_scan": "{name} (a deed scan)",
  "admin.settings.file_scans.name_deed_scan_accession_accession_number":
    "{name} (deed scan, accession {accessionNumber})",
  "admin.settings.file_scans.to_scan_every_file_again": "To scan every file again",
  "admin.settings.file_scans.n_files_are_clean":
    "{clean, plural, one {# file is clean} other {# files are clean}}",
  "admin.settings.file_scans.n_clean_files_are_waiting_to":
    "{rescanning, plural, one {# clean file is waiting to be scanned again (it can still be opened)} other {# clean files are waiting to be scanned again (they can still be opened)}}",
  "admin.settings.file_scans.n_new_files_are_waiting_for":
    "{pending, plural, one {# new file is waiting for its scan} other {# new files are waiting for their scan}}",
  "admin.settings.file_scans.n_files_from_before_scanning_was":
    "{unscanned, plural, one {# file from before scanning was turned on isn't scanned yet (it can still be opened)} other {# files from before scanning was turned on aren't scanned yet (they can still be opened)}}",
  "admin.settings.file_scans.n_files_couldn_t_be_scanned":
    "{failed, plural, one {# file couldn't be scanned yet (tried again later)} other {# files couldn't be scanned yet (tried again later)}}",
  "admin.settings.file_scans.n_files_are_too_large_to":
    "{tooLargeToScan, plural, one {# file is too large to scan: it can still be opened, but it hasn't been scanned for viruses (added before scanning was turned on or before the scanner's limit was lowered)} other {# files are too large to scan: they can still be opened, but they haven't been scanned for viruses (added before scanning was turned on or before the scanner's limit was lowered)}}",
  "admin.settings.file_scans.n_new_files_were_too_large":
    "{failedTooLarge, plural, one {# new file was too large for the scanner and can't be opened (not tried again until the scanner's limit is raised and every file is scanned again)} other {# new files were too large for the scanner and can't be opened (not tried again until the scanner's limit is raised and every file is scanned again)}}",
  "admin.settings.file_scans.n_files_hold_a_virus_and":
    "{infected, plural, one {# file holds a virus and is quarantined} other {# files hold a virus and are quarantined}}",
  "admin.settings.file_scans.n_files_will_be_scanned_again":
    "{queued, plural, one {# file} other {# files}} will be scanned again.",
  "admin.settings.file_scans.scan_them_again": "Scan them again",
  "admin.settings.file_scans.n_files_found_infected_earlier_stay":
    "{infected, plural, one {# file found infected earlier stays} other {# files found infected earlier stay}} quarantined.",
  "admin.settings.file_scans.the_file": "The file",
  "admin.settings.file_scans.to_release_a_quarantined_file": "To release a quarantined file",
  "admin.settings.file_scans.released_was_released_and_will_be":
    "{released} was released and will be scanned again. It can be opened once the scan finds it clean.",
  "admin.settings.file_scans.and_n_other_files":
    "and {item, plural, one {# other file} other {# other files}}",
  "admin.settings.file_scans.the_scanner_found_signature_quarantined_at":
    "the scanner found {signature}, {quarantinedAt}.",
  "admin.settings.file_scans.this_file": "this file",
  "admin.settings.file_scans.release_value": "Release {value}…",
  "admin.settings.file_scans.release_and_scan_again": "Release and scan again",
  "admin.settings.file_scans.say_why_this_is_a_false": "Say why this is a false positive.",
  "admin.settings.file_scans.use_one_line_of_at_most":
    "Use one line of at most {REASON_MAX} characters.",
  "admin.settings.file_scans.what_will_be_scanned_again_until":
    "{what} will be scanned again. Until that scan finds it clean, no one can open it; if the scanner still finds {signature}, it is quarantined again. Your name and reason are recorded with the file’s scan results.",
  "admin.settings.identifier_types.the_kinds_of_number_records":
    "The kinds of number records carry (accession numbers, object numbers, box labels), their format, and whether they may be shown on public sites. Each organization has its own; to change another organization's, work in one of its sites first.",
  "admin.settings.identifier_types.loading": "Loading…",
  "admin.settings.identifier_types.this_organization_has_no_id":
    "This organization has no ID number types yet.",
  "admin.settings.identifier_types.type": "Type",
  "admin.settings.identifier_types.format": "Format",
  "admin.settings.identifier_types.new_numbers": "New numbers",
  "admin.settings.identifier_types.unique": "Unique",
  "admin.settings.identifier_types.public": "Public",
  "admin.settings.identifier_types.any": "Any",
  "admin.settings.identifier_types.yes": "Yes",
  "admin.settings.identifier_types.staff_only": "Staff only",
  "admin.settings.identifier_types.back_to_the_id_number": "Back to the ID number types",
  "admin.settings.identifier_types.this_id_number_type_was":
    "This ID number type was changed somewhere else since this page read it. What you have typed is still here, but it can't be saved over the newer version.",
  "admin.settings.identifier_types.load_the_latest_version_and":
    "Load the latest version and discard my changes",
  "admin.settings.identifier_types.id_number_type": "ID number type",
  "admin.settings.identifier_types.new_id_number_type": "New ID number type",
  "admin.settings.identifier_types.key": "Key",
  "admin.settings.identifier_types.records_name_the_type_of":
    "Records name the type of each number by this. It can't change later.",
  "admin.settings.identifier_types.name": "Name",
  "admin.settings.identifier_types.what_staff_see_such_as":
    "What staff see, such as Accession number.",
  "admin.settings.identifier_types.optional_is_a_digit_a":
    "Optional. # is a digit, @ a letter, * either; '{'4'}' repeats the one before. For example ####.### or DHS-#'{'4'}'.",
  "admin.settings.identifier_types.between_the_year_and_the": "Between the year and the number",
  "admin.settings.identifier_types.starts_with": "Starts with",
  "admin.settings.identifier_types.digits": "Digits",
  "admin.settings.identifier_types.how_many_digits_the_running":
    "How many digits the running number has (1 to 9), with leading zeros.",
  "admin.settings.identifier_types.public_sites": "Public sites",
  "admin.settings.identifier_types.numbers_of_this_type_may":
    "Numbers of this type may be shown on public sites",
  "admin.settings.identifier_types.left_off_numbers_of_this":
    "Left off, numbers of this type are staff only: they never reach a public site.",
  "admin.settings.identifier_types.save": "Save",
  "admin.settings.identifier_types.the_server_checks_the_type":
    "The server checks the type before saving. Changes that affect numbers records already have, numbers that would show at once on published records, and published records a new format would take off the public sites are listed for you to confirm first.",
  "admin.settings.identifier_types.someone_else_changed_this_id":
    "Someone else changed this ID number type while you were editing. Your changes weren't saved.",
  "admin.settings.identifier_types.load_the_latest_version": "Load the latest version",
  "admin.settings.identifier_types.the_id_number_type_wasn":
    "The ID number type wasn't saved. These need fixing:",
  "admin.settings.identifier_types.saved": "Saved.",
  "admin.settings.identifier_types.show_the_records_to_fix": "Show the records to fix",
  "admin.settings.identifier_types.leave_without_saving": "Leave without saving?",
  "admin.settings.identifier_types.you_have_changes_to_this":
    "You have changes to this ID number type that are not saved.",
  "admin.settings.identifier_types.confirm_these_changes": "Confirm these changes",
  "admin.settings.identifier_types.that_is_too_many_to":
    " That is too many to list one by one: saving confirms that number, and asks again if it has changed meanwhile.",
  "admin.settings.identifier_types.show_these_records": "Show these records",
  "admin.settings.identifier_types.the_list_of_published_records":
    "The list of published records this takes off has changed since you last looked (a record was published or changed meanwhile). ",
  "admin.settings.identifier_types.show_the_records_this_takes": "Show the records this takes off",
  "admin.settings.identifier_types.create_id_number_type": "Create ID number type",
  "admin.settings.identifier_types.save_id_number_type": "Save ID number type",
  "admin.settings.identifier_types.id_number_types_of_organization_name":
    "ID number types of {organizationName}",
  "admin.settings.identifier_types.there_is_no_id_number_type":
    "There is no ID number type with that key in {organizationName}. {link}",
  "admin.settings.identifier_types.use_1_to_64_lower_case":
    "Use 1 to 64 lower case letters, digits and underscores, starting with a letter.",
  "admin.settings.identifier_types.key_key": "Key {key}",
  "admin.settings.identifier_types.n_published_records_show_as_not":
    "{dropped, plural, one {# published record shows} other {# published records show}} as not available on public sites until {count, plural, one {its number is} other {their numbers are}} fixed.",
  "admin.settings.identifier_types.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.settings.identifier_types.stay_on_this_id_number_type": "Stay on this ID number type",
  "admin.settings.identifier_types.save_with_these_changes": "Save with these changes",
  "admin.settings.identifier_types.this_change_shows_at_once_on":
    "This change shows at once on {publishedRecords, plural, one {# published record} other {# published records}} that {publishedRecords, plural, one {carries a number} other {carry numbers}} of this type.{what}",
  "admin.settings.identifier_types.now_n_published_records_would_show":
    "{count, plural, one {Now: 1 published record would show as not available on public sites until its number is fixed.} other {Now: # published records would show as not available on public sites until their numbers are fixed.}}",
  "admin.settings.map_settings.loading": "Loading…",
  "admin.settings.map_settings.maps": "Maps",
  "admin.settings.map_settings.a_page_s_map_block":
    "A page's map block shows its places on map tiles from the provider chosen here. The provider's server sees the address of everyone who views a page with a map, so say so in the site's privacy notice. Staff who pick a record's position on a map are shown the same provider's map. Without a provider, a map block shows only its list of places and positions are typed.",
  "admin.settings.map_settings.map_tiles": "Map tiles",
  "admin.settings.map_settings.tile_address_required": "Tile address (required)",
  "admin.settings.map_settings.an_https_address_with_z":
    "An https address with '{'z'}', '{'x'}' and '{'y'}', such as https://tile.example.org/'{'z'}'/'{'x'}'/'{'y'}'.png. Use only a provider whose terms allow this use.",
  "admin.settings.map_settings.credit_shown_under_each_map":
    "Credit shown under each map (required)",
  "admin.settings.map_settings.the_attribution_the_provider_s":
    "The attribution the provider's terms ask for.",
  "admin.settings.map_settings.link_for_the_credit_optional": "Link for the credit (optional)",
  "admin.settings.map_settings.closest_zoom_the_provider_offers":
    "Closest zoom the provider offers",
  "admin.settings.map_settings.1_to_22_19_for": "1 to 22 (19 for most).",
  "admin.settings.map_settings.someone_else_changed_the_system":
    "Someone else changed the System settings while you were editing.",
  "admin.settings.map_settings.load_their_version": "Load their version",
  "admin.settings.map_settings.saved": "Saved.",
  "admin.settings.map_settings.save_map_settings": "Save map settings",
  "admin.settings.map_settings.for_changes_to_the_map_settings": "For changes to the map settings",
  "admin.settings.map_settings.open_street_map_the_default": "OpenStreetMap (the default)",
  "admin.settings.map_settings.another_provider": "Another provider",
  "admin.settings.map_settings.no_maps": "No maps",
  "admin.settings.map_settings.open_street_map_s_own_tile":
    "OpenStreetMap's own tile servers, credited as “{attribution}”. Their policy allows maps like these, viewed by people; they are run by volunteers and may refuse heavy use. For a busy site, choose another provider.",
  "admin.settings.omeka_details.back_to_the_template": "Back to the template",
  "admin.settings.omeka_details.back_to_the_templates": "Back to the templates",
  "admin.settings.omeka_details.loading": "Loading…",
  "admin.settings.omeka_details.items_copied_from_omeka_kept":
    "Items copied from Omeka kept some details in their staff notes: the item's number, type, format, language, publisher, places, time period, rights holder and subject headings. Moving them adds public fields for these to the template and moves each line naming one of them out of the notes into its field. Every other line of the notes stays where it is and stays staff-only, the rights lines among them. A line whose values the public field already holds leaves the notes too. Each record keeps its earlier versions in its history.",
  "admin.settings.omeka_details.the_template_or_a_record":
    "The template or a record was changed after this plan was made, so nothing more was moved.",
  "admin.settings.omeka_details.plan_again": "Plan again",
  "admin.settings.omeka_details.nothing_to_move_no_record":
    "Nothing to move: no record of this template names an Omeka detail in its staff notes, and the template has every field already.",
  "admin.settings.omeka_details.the_template": "The template",
  "admin.settings.omeka_details.public_fields_to_add": "Public fields to add",
  "admin.settings.omeka_details.dublin_core_terms_to_add":
    "Dublin Core terms to add (fields no record holds a value in yet)",
  "admin.settings.omeka_details.left_alone_a_field_of":
    "Left alone: a field of that name is staff-only or of another kind",
  "admin.settings.omeka_details.public_but_not_in_dublin":
    "Public but not in Dublin Core yet: map them yourself in Dublin Core settings",
  "admin.settings.omeka_details.this_template_has_no_dublin":
    "This template has no Dublin Core mapping yet, so its records aren't shown on any public site. The move adds no Dublin Core terms; set up the mapping first if you want them.",
  "admin.settings.omeka_details.dublin_core": "Dublin Core",
  "admin.settings.omeka_details.records_whose_notes_name_omeka":
    "Records whose notes name Omeka details",
  "admin.settings.omeka_details.move": "Move",
  "admin.settings.omeka_details.published_records_show_the_moved":
    "Published records show the moved values on the public sites once saved. If your organization reviews changes, a published record's move waits for a reviewer instead.",
  "admin.settings.omeka_details.add_the_fields_only": "Add the fields only",
  "admin.settings.omeka_details.move_the_omeka_details": "Move the Omeka details?",
  "admin.settings.omeka_details.the_template_has_every_field":
    "The template has every field already.",
  "admin.settings.omeka_details.no_record_is_moved": "No record is moved.",
  "admin.settings.omeka_details.records_to_move": "Records to move",
  "admin.settings.omeka_details.a_change_of_it_already":
    "A change of it already waits for review, so it is left alone until that is decided.",
  "admin.settings.omeka_details.its_notes_don_t_mention":
    "Its notes don't mention Omeka: check these are Omeka details before ticking it.",
  "admin.settings.omeka_details.moves_to_public_fields": "Moves to public fields",
  "admin.settings.omeka_details.stays_in_the_staff_notes": "Stays in the staff notes",
  "admin.settings.omeka_details.nothing_of_it_would_move": "Nothing of it would move.",
  "admin.settings.omeka_details.its_notes_repeat_values_its":
    "Its notes repeat values its public fields already hold: those lines leave the notes, and nothing new is shown.",
  "admin.settings.omeka_details.done": "Done.",
  "admin.settings.omeka_details.identifier": "Identifier",
  "admin.settings.omeka_details.type": "Type",
  "admin.settings.omeka_details.publisher": "Publisher",
  "admin.settings.omeka_details.place_covered": "Place covered",
  "admin.settings.omeka_details.time_period": "Time period",
  "admin.settings.omeka_details.rights_holder": "Rights holder",
  "admin.settings.omeka_details.subject_heading_lcsh": "Subject heading (LCSH)",
  "admin.settings.omeka_details.the_template_has_no_field_for": "the template has no field for it",
  "admin.settings.omeka_details.that_field_is_staff_only_in":
    "that field is staff-only in this template",
  "admin.settings.omeka_details.that_field_is_of_another_kind":
    "that field is of another kind in this template",
  "admin.settings.omeka_details.a_value_doesn_t_fit_the":
    "a value doesn't fit the field, or the line holds a remark or another label as well",
  "admin.settings.omeka_details.the_field_takes_one_value_and":
    "the field takes one value and the line has several",
  "admin.settings.omeka_details.the_field_takes_one_value_and_2":
    "the field takes one value and already holds a different one",
  "admin.settings.omeka_details.moved": "Moved.",
  "admin.settings.omeka_details.proposed_waits_for_a_reviewer_before":
    "Proposed: waits for a reviewer before the public sites show it.",
  "admin.settings.omeka_details.nothing_left_to_move": "Nothing left to move.",
  "admin.settings.omeka_details.not_moved_it_was_changed_after":
    "Not moved: it was changed after the plan was made. Plan again.",
  "admin.settings.omeka_details.not_moved_a_change_of_it":
    "Not moved: a change of it already waits for review.",
  "admin.settings.omeka_details.there_is_no_template_with_that":
    "There is no template with that key in {organizationName}. {link}",
  "admin.settings.omeka_details.only_system_managers_can_move_the":
    "Only system managers can move the Omeka details. {back}",
  "admin.settings.omeka_details.this_template_has_no_staff_only":
    "This template has no staff-only notes field called staff_notes, so there are no Omeka details to move from it. {back}",
  "admin.settings.omeka_details.to_move_the_omeka_details_to":
    "To move the Omeka details to public fields",
  "admin.settings.omeka_details.omeka_details_for_key": "Omeka details for {key}",
  "admin.settings.omeka_details.template_version_template_version_notes_field":
    "Template version {templateVersion} · notes field {notesField}",
  "admin.settings.omeka_details.records_records_number": "Records ({records, number})",
  "admin.settings.omeka_details.tick_the_records_to_move_up":
    "Tick the records to move, up to {OMEKA_MOVE_LIMIT} at a time. Records whose notes don't mention Omeka are not ticked: their labels may mean something else, so read their values first. {selected, number} of {movableCount, number} ticked.",
  "admin.settings.omeka_details.move_the_details_of_n_records":
    "Move the details of {records, plural, one {# record} other {# records}}",
  "admin.settings.omeka_details.move_them": "Move them",
  "admin.settings.omeka_details.the_template_gains_n_public_fields":
    "The template gains {fieldsToAdd, plural, one {# public field} other {# public fields}}: {fieldsToAdd2}.",
  "admin.settings.omeka_details.n_records_move_the_values_listed":
    "{records, plural, one {# record moves} other {# records move}} the values listed, as the plan shows them now; anything changed since is left alone.",
  "admin.settings.omeka_details.field_as_term": "{field} as {term}",
  "admin.settings.omeka_details.dublin_core_gains_mapping_to_add":
    "Dublin Core gains {mappingToAdd}.",
  "admin.settings.omeka_details.title_record_id_version_version":
    "{title} ({recordId}, version {version})",
  "admin.settings.omeka_details.line_line_field_stays_in_the":
    "Line {line} ({field}) stays in the staff notes: {reason}.",
  "admin.settings.omeka_details.fields_added_fields_added": "Fields added: {fieldsAdded}.",
  "admin.settings.omeka_details.moved_count_number_waiting_for_a":
    "Moved: {count, number}. Waiting for a reviewer: {count2, number}.",
  "admin.settings.omeka_details.nothing_left_to_move_count_number":
    "Nothing left to move: {count, number}.",
  "admin.settings.omeka_details.not_moved": "Not moved:",
  "admin.settings.omeka_details.not_moved_outcome": "Not moved ({outcome}).",
  "admin.settings.omeka_details.format": "Format",
  "admin.settings.omeka_details.language": "Language",
  "admin.settings.publishing.loading": "Loading…",
  "admin.settings.publishing.review_before_publishing": "Review before publishing",
  "admin.settings.publishing.the_review_step_is_on":
    "The review step is on. A record is published only after it has been marked ready for review, and changes to published records wait for approval.",
  "admin.settings.publishing.the_review_step_is_off":
    "The review step is off. Anyone who may publish can publish a record straight from a draft.",
  "admin.settings.publishing.the_review_step_is_now": "The review step is now on.",
  "admin.settings.publishing.the_review_step_is_now_2": "The review step is now off.",
  "admin.settings.publishing.turn_the_review_step_off": "Turn the review step off",
  "admin.settings.publishing.turn_the_review_step_on": "Turn the review step on",
  "admin.settings.publishing.turn_the_review_step_on_2": "Turn the review step on?",
  "admin.settings.publishing.turn_the_review_step_off_2": "Turn the review step off?",
  "admin.settings.publishing.records_can_then_be_published":
    "Records can then be published straight from a draft again. Records and changes already waiting for review stay as they are until someone publishes or approves them.",
  "admin.settings.publishing.from_then_on_a_record":
    "From then on a record must be marked ready for review before it is published, and changes to published records wait for approval. Records that are already published stay published.",
  "admin.settings.publishing.to_change_the_review_step": "To change the review step",
  "admin.settings.publishing.for_organization_name_only": "For {organizationName} only.",
  "admin.settings.publishing.last_changed_on_day": "Last changed on {day}.",
  "admin.settings.publishing.turn_it_on": "Turn it on",
  "admin.settings.publishing.turn_it_off": "Turn it off",
  "admin.settings.record_links.a_record_that_can_t":
    "A record that can't be opened now (it may have been deleted or moved).",
  "admin.settings.record_links.loading": "Loading…",
  "admin.settings.record_links.untitled_record": "Untitled record",
  "admin.settings.record_links.hide_replace": "Hide {replace}",
  "admin.settings.record_links.title_it_belongs_to_no_site": "{title} (it belongs to no site)",
  "admin.settings.record_links.and_n_more_records":
    "and {ids, plural, one {# more record} other {# more records}}.",
  "admin.settings.record_types.the_names_catalogers_choose_from":
    "The names catalogers choose from when they make a record, such as Oral history or Lantern slide. Each is one of the six kinds of record and starts new records from one template. Each organization has its own; to change another organization's, work in one of its sites first.",
  "admin.settings.record_types.loading": "Loading…",
  "admin.settings.record_types.this_organization_has_no_record":
    "This organization has no record types yet.",
  "admin.settings.record_types.type": "Type",
  "admin.settings.record_types.kind_of_record": "Kind of record",
  "admin.settings.record_types.starts_from_template": "Starts from template",
  "admin.settings.record_types.back_to_the_record_types": "Back to the record types",
  "admin.settings.record_types.record_type": "Record type",
  "admin.settings.record_types.new_record_type": "New record type",
  "admin.settings.record_types.key": "Key",
  "admin.settings.record_types.records_name_their_type_by":
    "Records name their type by this, such as oral-history. It can't change later.",
  "admin.settings.record_types.name": "Name",
  "admin.settings.record_types.what_catalogers_see_such_as":
    "What catalogers see, such as Oral history.",
  "admin.settings.record_types.description": "Description",
  "admin.settings.record_types.optional_help_for_catalogers_choosing":
    "Optional. Help for catalogers choosing a type.",
  "admin.settings.record_types.icon": "Icon",
  "admin.settings.record_types.every_record_of_this_type":
    "Every record of this type is of this kind. It decides the record's fields and where it can be filed.",
  "admin.settings.record_types.no_template_for_this_kind": "No template for this kind",
  "admin.settings.record_types.choose_a_template": "Choose a template",
  "admin.settings.record_types.the_template_a_new_record":
    "The template a new record of this type follows. Only templates for this kind of record are listed.",
  "admin.settings.record_types.make_one_under_templates": "Make one under Templates",
  "admin.settings.record_types.records_already_of_this_type":
    "Records already of this type keep their own kind. If any are of another kind than the new one, you'll be asked to confirm, and those records won't pass their checks until they are moved to another type.",
  "admin.settings.record_types.save": "Save",
  "admin.settings.record_types.the_server_checks_the_type":
    "The server checks the type before saving. The name, description and template change nothing in records that already have this type.",
  "admin.settings.record_types.someone_else_changed_this_record":
    "Someone else changed this record type while you were editing. Your changes weren't saved.",
  "admin.settings.record_types.load_the_latest_version": "Load the latest version",
  "admin.settings.record_types.the_record_type_wasn_t":
    "The record type wasn't saved. See the fields marked above.",
  "admin.settings.record_types.saved": "Saved.",
  "admin.settings.record_types.leave_without_saving": "Leave without saving?",
  "admin.settings.record_types.you_have_changes_to_this":
    "You have changes to this record type that are not saved.",
  "admin.settings.record_types.confirm_this_change": "Confirm this change",
  "admin.settings.record_types.create_record_type": "Create record type",
  "admin.settings.record_types.save_record_type": "Save record type",
  "admin.settings.record_types.record_types_of_organization_name":
    "Record types of {organizationName}",
  "admin.settings.record_types.there_is_no_record_type_with":
    "There is no record type with that key in {organizationName}. {link}",
  "admin.settings.record_types.use_1_to_64_lower_case":
    "Use 1 to 64 lower case letters, digits, hyphens and underscores, starting with a letter.",
  "admin.settings.record_types.key_key": "Key {key}",
  "admin.settings.record_types.no_icon_chosen_the_type_s":
    "No icon chosen: the type's name decides, as before.",
  "admin.settings.record_types.no_template_applies_to_kind_records":
    "No template applies to {kind} records yet. {link} first.",
  "admin.settings.record_types.the_record_type_wasn_t_saved":
    "The record type wasn't saved. These need fixing:",
  "admin.settings.record_types.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.settings.record_types.stay_on_this_record_type": "Stay on this record type",
  "admin.settings.record_types.save_with_this_change": "Save with this change",
  "admin.settings.relationship_types.none_ticked_any_kind_of": "None ticked: any kind of record.",
  "admin.settings.relationship_types.a_new_relationship_type": "A new relationship type",
  "admin.settings.relationship_types.key": "Key",
  "admin.settings.relationship_types.lowercase_letters_digits_and_it":
    "Lowercase letters, digits and _; it never changes. For example photographed.",
  "admin.settings.relationship_types.read_from_the_record_that":
    "Read from the record that holds the link",
  "admin.settings.relationship_types.for_example_photographed": "For example photographed.",
  "admin.settings.relationship_types.read_from_the_record_linked": "Read from the record linked to",
  "admin.settings.relationship_types.for_example_photographed_by": "For example photographed by.",
  "admin.settings.relationship_types.kinds_can_be_added_never":
    "Kinds can be added, never taken away: links already made with this type must stay valid.",
  "admin.settings.relationship_types.save": "Save",
  "admin.settings.relationship_types.cancel": "Cancel",
  "admin.settings.relationship_types.relationship_types": "Relationship types",
  "admin.settings.relationship_types.no_relationship_types_yet": "No relationship types yet.",
  "admin.settings.relationship_types.one_way": "One way",
  "admin.settings.relationship_types.the_other_way": "The other way",
  "admin.settings.relationship_types.from": "From",
  "admin.settings.relationship_types.to": "To",
  "admin.settings.relationship_types.change": "Change",
  "admin.settings.relationship_types.add_a_relationship_type": "Add a relationship type",
  "admin.settings.relationship_types.objects": "Objects",
  "admin.settings.relationship_types.archival_units": "Archival units",
  "admin.settings.relationship_types.files": "Files",
  "admin.settings.relationship_types.people_and_organizations": "People and organizations",
  "admin.settings.relationship_types.places": "Places",
  "admin.settings.relationship_types.events": "Events",
  "admin.settings.relationship_types.only_system_managers_change_relationship_types":
    "Only system managers change relationship types.",
  "admin.settings.relationship_types.someone_else_saved_this_since_you":
    "Someone else saved this since you opened it. Reload it.",
  "admin.settings.relationship_types.any_record": "any record",
  "admin.settings.relationship_types.change_label": "Change {label}",
  "admin.settings.relationship_types.records_that_may_hold_such_a":
    "Records that may hold such a link",
  "admin.settings.relationship_types.records_such_a_link_may_point":
    "Records such a link may point to",
  "admin.settings.relationship_types.photographed": "photographed",
  "admin.settings.relationship_types.photographed_by": "photographed by",
  "admin.settings.relationship_types.kinds_of_link_between_records_read":
    "Kinds of link between records, read both ways: a photographer {name} a print, and the print was {name2} the photographer. A record link can name one by its key.",
  "admin.settings.settings.system_settings": "System settings",
  "admin.settings.settings.only_system_managers_can_see":
    "Only system managers can see or change System settings. Ask one if something here needs changing.",
  "admin.settings.settings.settings_for_the_whole_of":
    "Settings for the whole of Oculus, for every organization and site. Only system managers see these. Adding or renaming a site, changing the sign-in rules, the time zone or the finding aid settings and turning the review step on or off ask for your password again if you signed in a while ago.",
  "admin.settings.settings.sites": "Sites",
  "admin.settings.settings.templates": "Templates",
  "admin.settings.settings.id_numbers": "ID numbers",
  "admin.settings.settings.relationships": "Relationships",
  "admin.settings.settings.custom_roles": "Custom roles",
  "admin.settings.settings.record_types": "Record types",
  "admin.settings.settings.sign_in_rules": "Sign-in rules",
  "admin.settings.settings.publishing": "Publishing",
  "admin.settings.settings.maps": "Maps",
  "admin.settings.settings.api_keys": "API keys",
  "admin.settings.settings.time_zone": "Time zone",
  "admin.settings.settings.finding_aids": "Finding aids",
  "admin.settings.settings.virus_scanning": "Virus scanning",
  "admin.settings.settings.updates": "Updates",
  "admin.settings.settings.removed_files": "Removed files",
  "admin.settings.settings.backups": "Backups",
  "admin.settings.settings.claude": "Claude",
  "admin.settings.settings.problems": "Problems",
  "admin.settings.settings.health": "Health",
  "admin.settings.settings.save_name": "Save name",
  "admin.settings.settings.cancel": "Cancel",
  "admin.settings.settings.rename": "Rename",
  "admin.settings.settings.each_site_keeps_its_own":
    "Each site keeps its own items, people and public pages. Every site belongs to one organization.",
  "admin.settings.settings.there_are_no_sites_yet": "There are no sites yet.",
  "admin.settings.settings.site": "Site",
  "admin.settings.settings.organization": "Organization",
  "admin.settings.settings.public_address": "Public address",
  "admin.settings.settings.public_site": "Public site",
  "admin.settings.settings.password": "Password",
  "admin.settings.settings.actions": "Actions",
  "admin.settings.settings.add_a_site": "Add a site",
  "admin.settings.settings.site_name": "Site name",
  "admin.settings.settings.for_example_digital_archive_you":
    "For example: Digital archive. You can change it later.",
  "admin.settings.settings.public_address_name": "Public address name",
  "admin.settings.settings.it_has_no_public_address":
    "It has no public address yet: give it one in the list above. ",
  "admin.settings.settings.add_site": "Add site",
  "admin.settings.settings.loading": "Loading…",
  "admin.settings.settings.these_apply_to_sessions_started":
    "These apply to sessions started after a change; people already signed in keep theirs, except that a rule which no longer lets someone in with the password alone signs them out at once (you too, if that is how you signed in).",
  "admin.settings.settings.sign_out_after_this_many": "Sign out after this many minutes unused",
  "admin.settings.settings.5_to_720_minutes_30":
    "5 to 720 minutes (30 by default). A warning shows a minute before. No longer than the limit beside it.",
  "admin.settings.settings.sign_out_after_this_many_2": "Sign out after this many minutes in all",
  "admin.settings.settings.60_to_1_440_minutes": "60 to 1,440 minutes (24 hours).",
  "admin.settings.settings.ways_people_may_sign_in": "Ways people may sign in (at least one)",
  "admin.settings.settings.an_emailed_code_is_easier":
    "An emailed code is easier; an authenticator app is safer: anyone who can read a person's email, or who has the database's password, can pass an emailed code. People already set up keep their method and use it while it is ticked; with Password only ticked and their method unticked, they sign in with the password alone (their set-up is kept for when it is ticked again). Emailed codes need Oculus's email to be set up.",
  "admin.settings.settings.with_password_only_allowed_anyone":
    "With password only allowed, anyone who learns a staff member's password gets in: nothing else is asked of people who haven't set up a code, or whose method (authenticator app or emailed code) is unticked here, system managers included. Only people whose method is still ticked still need their code.",
  "admin.settings.settings.choose_at_least_one_way": "Choose at least one way to sign in.",
  "admin.settings.settings.someone_else_changed_these_rules":
    "Someone else changed these rules while you were editing.",
  "admin.settings.settings.load_their_version": "Load their version",
  "admin.settings.settings.saved": "Saved.",
  "admin.settings.settings.save_sign_in_rules": "Save sign-in rules",
  "admin.settings.settings.only_system_managers_can_change_this":
    "Only system managers can change this.",
  "admin.settings.settings.that_isn_t_there_any_more":
    "That isn't there any more. Reload the page.",
  "admin.settings.settings.these_need_fixing": "These need fixing:",
  "admin.settings.settings.for_changes_to_sites": "For changes to sites",
  "admin.settings.settings.new_name_for_site_name": "New name for {siteName}",
  "admin.settings.settings.renamed": "Renamed.",
  "admin.settings.settings.switch_to_organization_name_to_manage":
    "Switch to {organizationName} to manage it",
  "admin.settings.settings.for_site_name": "for {siteName}",
  "admin.settings.settings.site_settings": "Site settings",
  "admin.settings.settings.rename_site_name": "Rename {siteName}",
  "admin.settings.settings.the_site_s_public_pages_will":
    "The site's public pages will be at {pathBase}{what}/. Lower-case letters, digits and single hyphens. Leave it empty to have one made from the site's name. You can change it later.",
  "admin.settings.settings.it_will_belong_to_organization_name":
    "It will belong to {organizationName}.",
  "admin.settings.settings.its_public_pages_are_at_path":
    "Its public pages are at {pathBase}{publicPath}/.",
  "admin.settings.settings.added_the_site_made_what_it":
    "Added the site “{made}”. {what}It starts with draft pages (About, Our Collections, Research, Contact and more), menus and a footer: fill in the wording in brackets in Site Design, then publish. Give people a role on it next.",
  "admin.settings.settings.for_changes_to_the_sign_in": "For changes to the sign-in rules",
  "admin.settings.settings.password_only_no_code_for_people":
    "Password only (no code for people who haven't set one up, or whose method is unticked)",
  "admin.settings.settings.password_and_an_emailed_code": "Password and an emailed code",
  "admin.settings.settings.password_and_a_code_from_an":
    "Password and a code from an authenticator app",
  "admin.settings.site_password.couldn_t_check": "Couldn't check",
  "admin.settings.site_password.checking": "Checking…",
  "admin.settings.site_password.has_a_password": "Has a password",
  "admin.settings.site_password.no_password": "No password",
  "admin.settings.site_password.the_same_password_again": "The same password again",
  "admin.settings.site_password.save_password": "Save password",
  "admin.settings.site_password.cancel": "Cancel",
  "admin.settings.site_password.remove_password": "Remove password",
  "admin.settings.site_password.keep_it": "Keep it",
  "admin.settings.site_password.change_password": "Change password",
  "admin.settings.site_password.set_password": "Set password",
  "admin.settings.site_password.remove": "Remove",
  "admin.settings.site_password.the_password_of_site_name_can":
    "The password of {siteName} can't be checked any more, so nobody with a role there can open the site. Set it again.",
  "admin.settings.site_password.the_password_of_site_name_is":
    "The password of {siteName} is stored with older protection. Set it again (the same password is fine; staff enter it once more) so it keeps working after a later update.",
  "admin.settings.site_password.for_changes_to_a_site_s": "For changes to a site's password",
  "admin.settings.site_password.password_saved_staff_enter_it_the":
    "Password saved. Staff enter it the next time they open the site.",
  "admin.settings.site_password.password_removed_anyone_with_a_role":
    "Password removed. Anyone with a role on the site can open it.",
  "admin.settings.site_password.this_site_had_no_password_any":
    "This site had no password any more.",
  "admin.settings.site_password.the_two_passwords_aren_t_the": "The two passwords aren't the same.",
  "admin.settings.site_password.new_password_for_site_name": "New password for {siteName}",
  "admin.settings.site_password.at_least_min_length_number_characters":
    "At least {MIN_LENGTH, number} characters. Staff who work on this site share it, so use a phrase that isn't the site's name.",
  "admin.settings.site_password.remove_the_password_of_site_name":
    "Remove the password of {siteName}",
  "admin.settings.site_password.remove_the_password_anyone_with_a":
    "Remove the password? Anyone with a role on {siteName} will open it without one.",
  "admin.settings.site_password.what_of_site_name": "{what} of {siteName}",
  "admin.settings.site_public_path.save_address": "Save address",
  "admin.settings.site_public_path.cancel": "Cancel",
  "admin.settings.site_public_path.this_site_has_no_public": "This site has no public address yet.",
  "admin.settings.site_public_path.give_it_an_address": "Give it an address",
  "admin.settings.site_public_path.change_address": "Change address",
  "admin.settings.site_public_path.for_changes_to_a_site_s":
    "For changes to a site's public address",
  "admin.settings.site_public_path.address_taken_away_the_site_has":
    "Address taken away. The site has no public address now.",
  "admin.settings.site_public_path.saved_the_site_is_at_base":
    "Saved. The site is at {base}{publicPath}/ now.",
  "admin.settings.site_public_path.saved_the_site_is_at_base_2":
    "Saved. The site is at {base}{publicPath}/ now; links to /{now}/ are sent there.",
  "admin.settings.site_public_path.base_now_set_in_the_server":
    "{base}{now}/ (set in the server's settings file, OCULUS_PATH_SITES)",
  "admin.settings.site_public_path.public_address_name_for_site_name":
    "Public address name for {siteName}",
  "admin.settings.site_public_path.the_site_will_be_at_base":
    "The site will be at {base}{what}/. Lower-case letters, digits and single hyphens. Leave it empty to take the address away.",
  "admin.settings.site_public_path.give_site_name_a_public_address":
    "Give {siteName} a public address",
  "admin.settings.site_public_path.change_the_public_address_of_site":
    "Change the public address of {siteName}",
  "admin.settings.starter_links.back_to_the_template": "Back to the template",
  "admin.settings.starter_links.back_to_the_templates": "Back to the templates",
  "admin.settings.starter_links.loading": "Loading…",
  "admin.settings.starter_links.the_starter_item_template_has":
    "The starter item template has three public fields that link to other records: Creator (a person or organization), Place and Related items. This adds the ones this template lacks, after its last public field, and adds them to Dublin Core where no record holds a value yet. Nothing is removed or changed, and no record is saved. A link shows on a public site only when the record it names is published on that site; the plain text Creator and Place fields stay as they are.",
  "admin.settings.starter_links.done": "Done.",
  "admin.settings.starter_links.no_field_needed_adding": " No field needed adding.",
  "admin.settings.starter_links.the_template_was_changed_after":
    "The template was changed after this plan was made, so nothing was added.",
  "admin.settings.starter_links.plan_again": "Plan again",
  "admin.settings.starter_links.the_fields_were_added_but":
    "The fields were added, but their Dublin Core entries were not. Run it again to finish.",
  "admin.settings.starter_links.nothing_to_add_this_template":
    "Nothing to add: this template has the starter link fields already.",
  "admin.settings.starter_links.the_template": "The template",
  "admin.settings.starter_links.fields_to_add": "Fields to add",
  "admin.settings.starter_links.dublin_core_entries_to_add":
    "Dublin Core entries to add (fields no record holds a value in yet)",
  "admin.settings.starter_links.held_records_still_hold_values":
    "Held: records still hold values under an older field of that name, so a person settles it in the template editor",
  "admin.settings.starter_links.left_alone_a_field_of":
    "Left alone: a field of that name is staff-only or of another kind",
  "admin.settings.starter_links.public_but_not_in_dublin":
    "Public but not in Dublin Core yet: map them yourself in Dublin Core settings",
  "admin.settings.starter_links.this_template_has_no_dublin":
    "This template has no Dublin Core mapping yet, so its records aren't shown on any public site. No Dublin Core entries are added; set up the mapping first if you want them.",
  "admin.settings.starter_links.dublin_core": "Dublin Core",
  "admin.settings.starter_links.add": "Add",
  "admin.settings.starter_links.add_the_starter_link_fields": "Add the starter link fields",
  "admin.settings.starter_links.add_the_starter_link_fields_2": "Add the starter link fields?",
  "admin.settings.starter_links.the_template_has_every_field":
    "The template has every field already.",
  "admin.settings.starter_links.creator_linked_record": "Creator (linked record)",
  "admin.settings.starter_links.place_linked_record": "Place (linked record)",
  "admin.settings.starter_links.related_items": "Related items",
  "admin.settings.starter_links.there_is_no_template_with_that":
    "There is no template with that key in {organizationName}. {link}",
  "admin.settings.starter_links.only_system_managers_can_add_the":
    "Only system managers can add the starter link fields. {back}",
  "admin.settings.starter_links.the_starter_link_fields_are_for":
    "The starter link fields are for templates of objects, archival units or digital assets, and this template is for something else. {back}",
  "admin.settings.starter_links.to_add_the_starter_link_fields":
    "To add the starter link fields to this template",
  "admin.settings.starter_links.starter_link_fields_for_key": "Starter link fields for {key}",
  "admin.settings.starter_links.template_version_template_version":
    "Template version {templateVersion}",
  "admin.settings.starter_links.fields_added_fields_added": "Fields added: {fieldsAdded}.",
  "admin.settings.starter_links.field_as_term": "{field} as {term}",
  "admin.settings.starter_links.dublin_core_gained_mapping_added":
    "Dublin Core gained {mappingAdded}.",
  "admin.settings.starter_links.add_them": "Add them",
  "admin.settings.starter_links.the_template_gains_n_public_fields":
    "The template gains {fieldsToAdd, plural, one {# public field} other {# public fields}}: {fieldsToAdd2}.",
  "admin.settings.starter_links.dublin_core_gains_mapping_to_add":
    "Dublin Core gains {mappingToAdd}.",
  "admin.settings.system_health.health": "Health",
  "admin.settings.system_health.what_this_server_lets_oculus":
    "What this server lets Oculus do. Oculus tries each thing for real and says which way it works here, what is missing and how to fix it. Nothing is changed, and no setting's value is shown.",
  "admin.settings.system_health.checking": "Checking…",
  "admin.settings.system_health.check_now": "Check now",
  "admin.settings.system_health.checking_this_can_take_up":
    "Checking… this can take up to half a minute.",
  "admin.settings.system_health.each_feature": "Each feature",
  "admin.settings.system_health.changed": "Changed",
  "admin.settings.system_health.to_do_better": "To do better: ",
  "admin.settings.system_health.how_to_fix": "How to fix: ",
  "admin.settings.system_health.works": "Works",
  "admin.settings.system_health.works_another_way": "Works another way",
  "admin.settings.system_health.something_is_missing": "Something is missing",
  "admin.settings.system_health.can_t_work_here": "Can't work here",
  "admin.settings.system_health.n_things_stop_oculus_from_working":
    "{stops, plural, one {# thing stops} other {# things stop}} Oculus from working fully here. Fix {stops, plural, one {it} other {them}} first.",
  "admin.settings.system_health.oculus_works_here_n_things_are":
    "Oculus works here; {warnings, plural, one {# thing is} other {# things are}} missing.",
  "admin.settings.system_health.everything_oculus_needs_works_here":
    "Everything Oculus needs works here.",
  "admin.settings.system_health.last_checked_value_oculus_version":
    "Last checked {value}, Oculus {version}",
  "admin.settings.system_health.in_use_using": "In use: {using}.",
  "admin.settings.system_health.name_to_locale_date_string_it":
    "{name} {toLocaleDateString}: it was “{word}”, using {using}.",
  "admin.settings.system_problems.problems": "Problems",
  "admin.settings.system_problems.errors_and_failed_checks_oculus":
    "Errors and failed checks Oculus noticed in itself. They hold only where something went wrong and in which part of the code, never records, people or what anyone typed.",
  "admin.settings.system_problems.run_the_checks_now": "Run the checks now",
  "admin.settings.system_problems.show": "Show",
  "admin.settings.system_problems.check_results": "Check results",
  "admin.settings.system_problems.loading": "Loading…",
  "admin.settings.system_problems.no_problems_recorded": "No problems recorded.",
  "admin.settings.system_problems.hide_details": "Hide details",
  "admin.settings.system_problems.details": "Details",
  "admin.settings.system_problems.code_locations": "Code locations",
  "admin.settings.system_problems.state": "State",
  "admin.settings.system_problems.note": "Note",
  "admin.settings.system_problems.save": "Save",
  "admin.settings.system_problems.ask_claude_to_diagnose": "Ask Claude to diagnose",
  "admin.settings.system_problems.report_to_oculus_developers_opens":
    "Report to Oculus developers (opens GitHub; you review it before sending)",
  "admin.settings.system_problems.server": "Server",
  "admin.settings.system_problems.a_request": "A request",
  "admin.settings.system_problems.the_admin_in_a_browser": "The admin in a browser",
  "admin.settings.system_problems.a_background_job": "A background job",
  "admin.settings.system_problems.a_check": "A check",
  "admin.settings.system_problems.open": "Open",
  "admin.settings.system_problems.diagnosed": "Diagnosed",
  "admin.settings.system_problems.fixed": "Fixed",
  "admin.settings.system_problems.ignored": "Ignored",
  "admin.settings.system_problems.all_but_ignored": "All but ignored",
  "admin.settings.system_problems.everything": "Everything",
  "admin.settings.system_problems.source_n_times_last_problem_state":
    "{source} · {occurrences, plural, one {# time} other {# times}} · last {problem} · {state}",
  "admin.settings.system_problems.code_error_code": "Code {errorCode}.",
  "admin.settings.system_problems.first_seen_problem_what": "First seen {problem}.{what}",
  "admin.settings.template_editor.a_template_says_which_fields":
    "A template says which fields a kind of record has. Each organization has its own; to change another organization's, work in one of its sites first.",
  "admin.settings.template_editor.loading": "Loading…",
  "admin.settings.template_editor.this_organization_has_no_templates":
    "This organization has no templates yet.",
  "admin.settings.template_editor.template": "Template",
  "admin.settings.template_editor.for": "For",
  "admin.settings.template_editor.fields": "Fields",
  "admin.settings.template_editor.version": "Version",
  "admin.settings.template_editor.start_from_a_standard": "Start from a standard",
  "admin.settings.template_editor.a_new_template_with_a":
    "A new template with a standard's fields, each citing its element, and its Dublin Core mapping. DACS is the usual choice in the United States; ISAD(G) is the international standard and RAD is Canada's.",
  "admin.settings.template_editor.standard": "Standard",
  "admin.settings.template_editor.choose_a_standard": "Choose a standard",
  "admin.settings.template_editor.key": "Key",
  "admin.settings.template_editor.records_name_their_template_by":
    "Records name their template by this. It can't change later.",
  "admin.settings.template_editor.name": "Name",
  "admin.settings.template_editor.optional_the_standard_s_name":
    "Optional. The standard's name is used when left empty.",
  "admin.settings.template_editor.making_the_template": "Making the template…",
  "admin.settings.template_editor.make_the_template": "Make the template",
  "admin.settings.template_editor.back_to_the_templates": "Back to the templates",
  "admin.settings.template_editor.new_template": "New template",
  "admin.settings.template_editor.dublin_core_mapping": "Dublin Core mapping",
  "admin.settings.template_editor.omeka_details_in_staff_notes": "Omeka details in staff notes",
  "admin.settings.template_editor.starter_link_fields": "Starter link fields",
  "admin.settings.template_editor.description": "Description",
  "admin.settings.template_editor.optional_shown_to_staff_choosing":
    "Optional. Shown to staff choosing a template.",
  "admin.settings.template_editor.used_for": "Used for",
  "admin.settings.template_editor.no_fields_yet": "No fields yet.",
  "admin.settings.template_editor.save": "Save",
  "admin.settings.template_editor.the_server_checks_the_template":
    "The server checks the template before saving. Changes to fields records already use, and changes that show values on published records, are listed for you to confirm first.",
  "admin.settings.template_editor.someone_else_saved_this_template":
    "Someone else saved this template while you were editing. Your changes weren't saved.",
  "admin.settings.template_editor.load_the_latest_version": "Load the latest version",
  "admin.settings.template_editor.the_template_wasn_t_saved":
    "The template wasn't saved. These need fixing:",
  "admin.settings.template_editor.saved": "Saved.",
  "admin.settings.template_editor.leave_without_saving": "Leave without saving?",
  "admin.settings.template_editor.you_have_changes_to_this":
    "You have changes to this template that are not saved.",
  "admin.settings.template_editor.confirm_these_changes": "Confirm these changes",
  "admin.settings.template_editor.show_these_records": "Show these records",
  "admin.settings.template_editor.create_template": "Create template",
  "admin.settings.template_editor.save_template": "Save template",
  "admin.settings.template_editor.move_up": "Move up",
  "admin.settings.template_editor.move_down": "Move down",
  "admin.settings.template_editor.remove": "Remove",
  "admin.settings.template_editor.records_store_the_value_under":
    "Records store the value under this. It can't change once saved.",
  "admin.settings.template_editor.records_store_the_value_under_2":
    "Records store the value under this, so it can't change.",
  "admin.settings.template_editor.label": "Label",
  "admin.settings.template_editor.kind": "Kind",
  "admin.settings.template_editor.who_sees_it": "Who sees it",
  "admin.settings.template_editor.money_email_addresses_and_phone":
    "Money, email addresses and phone numbers are always staff only.",
  "admin.settings.template_editor.help": "Help",
  "admin.settings.template_editor.optional_shown_beside_the_field":
    "Optional. Shown beside the field in the record editor.",
  "admin.settings.template_editor.required": "Required",
  "admin.settings.template_editor.can_repeat": "Can repeat",
  "admin.settings.template_editor.passed_down_to_lower_levels": "Passed down to lower levels",
  "admin.settings.template_editor.longest_value_allowed_characters":
    "Longest value allowed (characters)",
  "admin.settings.template_editor.optional_leave_empty_for_the":
    "Optional. Leave empty for the usual limit.",
  "admin.settings.template_editor.smallest_value_allowed": "Smallest value allowed",
  "admin.settings.template_editor.optional": "Optional.",
  "admin.settings.template_editor.largest_value_allowed": "Largest value allowed",
  "admin.settings.template_editor.offer_as_a_sort_on": "Offer as a sort on the public search",
  "admin.settings.template_editor.visitors_can_sort_search_results":
    "Visitors can sort search results by this date, oldest or newest first.",
  "admin.settings.template_editor.visitors_can_sort_search_results_2":
    "Visitors can sort search results by this value, lowest or highest first.",
  "admin.settings.template_editor.only_a_public_field_can":
    "Only a public field can be offered as a sort.",
  "admin.settings.template_editor.choices": "Choices",
  "admin.settings.template_editor.no_choices_yet": "No choices yet.",
  "admin.settings.template_editor.parts_of_the_group": "Parts of the group",
  "admin.settings.template_editor.each_value_of_this_field":
    "Each value of this field is these parts filled in together, such as a measurement’s dimension, value and unit.",
  "admin.settings.template_editor.no_parts_yet": "No parts yet.",
  "admin.settings.template_editor.one_per_line_what_is":
    "One per line: what is stored | what people see, e.g. height | Height.",
  "admin.settings.template_editor.screens_for_roles": "Screens for roles",
  "admin.settings.template_editor.a_simpler_record_form_for":
    "A simpler record form for some roles, such as volunteers or scanners: they see only the fields listed here, and can still show every field. It is not a permission: every save is checked in full, and fields they don’t see keep their values. A role has at most one screen per template, and someone holding a role no screen lists sees the full form.",
  "admin.settings.template_editor.no_screens": "No screens.",
  "admin.settings.template_editor.templates_of_organization_name":
    "Templates of {organizationName}",
  "admin.settings.template_editor.for_changes_to_templates": "For changes to templates",
  "admin.settings.template_editor.use_1_to_64_lower_case":
    "Use 1 to 64 lower case letters, digits, hyphens and underscores, starting with a letter.",
  "admin.settings.template_editor.description_fields_fields": "{description} {fields} fields.",
  "admin.settings.template_editor.there_is_no_template_with_that":
    "There is no template with that key in {organizationName}. {link}",
  "admin.settings.template_editor.key_key_version_version": "Key {key} · version {version}",
  "admin.settings.template_editor.add_a_field": "Add a field",
  "admin.settings.template_editor.leave_and_discard_my_changes": "Leave and discard my changes",
  "admin.settings.template_editor.stay_on_this_template": "Stay on this template",
  "admin.settings.template_editor.save_with_these_changes": "Save with these changes",
  "admin.settings.template_editor.this_change_shows_values_at_once":
    "This change shows values at once on {publishedRecords, plural, one {# published record} other {# published records}}.",
  "admin.settings.template_editor.field_index": "Field {index}",
  "admin.settings.template_editor.use_1_to_64_lower_case_2":
    "Use 1 to 64 lower case letters, digits and underscores, starting with a letter.",
  "admin.settings.template_editor.move_up_name": "Move up {name}",
  "admin.settings.template_editor.move_down_name": "Move down {name}",
  "admin.settings.template_editor.remove_name": "Remove {name}",
  "admin.settings.template_editor.staff_only": "Staff only",
  "admin.settings.template_editor.public_once_published": "Public, once published",
  "admin.settings.template_editor.choice_index_stored_as": "Choice {index}: stored as",
  "admin.settings.template_editor.choice_index_shown_as": "Choice {index}: shown as",
  "admin.settings.template_editor.remove_choice_index": "Remove choice {index}",
  "admin.settings.template_editor.add_a_choice": "Add a choice",
  "admin.settings.template_editor.part_n_key": "Part {n}: key",
  "admin.settings.template_editor.part_n_name": "Part {n}: name",
  "admin.settings.template_editor.part_n_kind": "Part {n}: kind",
  "admin.settings.template_editor.part_n_required": "Part {n}: required",
  "admin.settings.template_editor.optional_2": "Optional",
  "admin.settings.template_editor.remove_part_n": "Remove part {n}",
  "admin.settings.template_editor.part_n_choices": "Part {n}: choices",
  "admin.settings.template_editor.add_a_part": "Add a part",
  "admin.settings.template_editor.screen_n": "Screen {n}",
  "admin.settings.template_editor.screen_n_name": "Screen {n}: name",
  "admin.settings.template_editor.remove_screen_n": "Remove screen {n}",
  "admin.settings.template_editor.roles_using_name": "Roles using {name}",
  "admin.settings.template_editor.fields_on_name": "Fields on {name}",
  "admin.settings.template_editor.field_value": "Field {value}",
  "admin.settings.template_editor.add_a_screen": "Add a screen",
  "admin.settings.time_zone.loading": "Loading…",
  "admin.settings.time_zone.time_zone": "Time zone",
  "admin.settings.time_zone.an_access_restriction_that_ends":
    "An access restriction that ends on a date ends when that day begins in this time zone.",
  "admin.settings.time_zone.change_the_time_zone": "Change the time zone",
  "admin.settings.time_zone.new_time_zone": "New time zone",
  "admin.settings.time_zone.an_area_and_a_place":
    "An area and a place, such as America/Chicago, America/New_York or Europe/London, or UTC.",
  "admin.settings.time_zone.to_change_the_time_zone": "To change the time zone",
  "admin.settings.time_zone.type_a_time_zone_as_an":
    "Type a time zone as an area and a place, such as America/Chicago or Europe/London, or UTC.",
  "admin.settings.time_zone.the_time_zone_is_already_time": "The time zone is already {timeZone}.",
  "admin.settings.time_zone.for_organization_name_only": "For {organizationName} only.",
  "admin.settings.time_zone.the_time_zone_is_time_zone":
    "The time zone is {timeZone}, but the database no longer knows that name, so Oculus can’t tell what day it is there. Until a current name is chosen below, records can’t be published or shown on the public sites.",
  "admin.settings.time_zone.the_time_zone_is_time_zone_2":
    "The time zone is {timeZone}. Today is {day} there.",
  "admin.settings.time_zone.the_time_zone_is_now_changed": "The time zone is now {changedTo}.",
  "admin.settings.time_zone.use_this_computer_s_time_zone":
    "Use this computer’s time zone ({here})",
  "admin.settings.time_zone.change_the_time_zone_to_target": "Change the time zone to {target}?",
  "admin.settings.time_zone.change_it": "Change it",
  "admin.settings.time_zone.from_then_on_organization_name_s":
    "From then on, {organizationName}’s day begins and ends in {target}. A record held back until a date becomes public when that day begins there, which can be some hours earlier or later than it is now. Records already public or held back are brought into line at the next daily check of access restrictions.",
  "admin.settings.updates.updates": "Updates",
  "admin.settings.updates.the_update_job_hasn_t":
    "The update job hasn't run yet. Add it to the host's scheduled jobs (cron), as deploy/siteground/README.md says, and this shows its first check within half an hour.",
  "admin.settings.updates.the_update_job_s_status":
    "The update job's status can't be read. Look at ~/oculus-update.log on the server.",
  "admin.settings.updates.the_update_job_hasn_t_2":
    "The update job hasn't run since then, so this site has stopped updating itself. Check the host's scheduled jobs (on SiteGround: Site Tools, Devs, Cron Jobs) for update.sh --when-due every 5 minutes, and read ~/oculus-update.log on the server.",
  "admin.settings.updates.up_to_date_with_github": "Up to date with GitHub.",
  "admin.settings.updates.updated_to_the_latest_version":
    "Updated to the latest version from GitHub at the last check.",
  "admin.settings.updates.github_is_still_building_this":
    "GitHub is still building this version. The update job installs it by itself when the build is published (usually within a few minutes), or builds it on this server after half an hour. Install update builds it on this server at once.",
  "admin.settings.updates.github_couldn_t_be_reached":
    "GitHub couldn't be reached at the last check. The job tries again in half an hour.",
  "admin.settings.updates.the_version_on_github_doesn":
    "The version on GitHub doesn't follow this one (its history was rewritten), so nothing is updated until a person looks. See ~/oculus-update.log on the server.",
  "admin.settings.updates.running": "Running",
  "admin.settings.updates.available": "Available",
  "admin.settings.updates.nothing_newer_this_is_the": "nothing newer: this is the latest version",
  "admin.settings.updates.update": "Update",
  "admin.settings.updates.check_for_updates_now": "Check for updates now",
  "admin.settings.updates.checking_for_updates": "Checking for updates",
  "admin.settings.updates.only_system_managers_can_update":
    "Only system managers can update Oculus.",
  "admin.settings.updates.loading": "Loading…",
  "admin.settings.updates.the_change_is_made_oculus":
    "The change is made. Oculus is restarting; this page will reconnect in a moment.",
  "admin.settings.updates.the_change_is_made_restart":
    "The change is made. Restart Oculus from your host's control panel to finish.",
  "admin.settings.updates.working": "Working…",
  "admin.settings.updates.that_step_failed": "That step failed.",
  "admin.settings.updates.it_doesn_t_change_the":
    "It doesn't change the database, so you can go back to this version afterwards.",
  "admin.settings.updates.cancel": "Cancel",
  "admin.settings.updates.install": "Install…",
  "admin.settings.updates.remove_this_package": "Remove this package",
  "admin.settings.updates.upload_an_update_package": "Upload an update package",
  "admin.settings.updates.update_package_zip": "Update package (.zip)",
  "admin.settings.updates.uploading": "Uploading",
  "admin.settings.updates.upload_and_check": "Upload and check",
  "admin.settings.updates.go_back": "Go back…",
  "admin.settings.updates.the_last_update_changed_the":
    "The last update changed the database, so the older version can't run on it. To go back, restore the backup taken before that update.",
  "admin.settings.updates.history": "History",
  "admin.settings.updates.when": "When",
  "admin.settings.updates.change": "Change",
  "admin.settings.updates.installed": "Installed",
  "admin.settings.updates.went_back_to": "Went back to",
  "admin.settings.updates.automatically": ", automatically",
  "admin.settings.updates.updates_from_github": "Updates from GitHub",
  "admin.settings.updates.it_hasn_t_looked_yet": "It hasn't looked yet.",
  "admin.settings.updates.no_newer_release_is_available": "No newer release is available.",
  "admin.settings.updates.it_changes_the_database_so":
    "It changes the database, so it is installed with npm run release -- install on the server after it is downloaded and checked.",
  "admin.settings.updates.it_doesn_t_change_the_2": "It doesn't change the database.",
  "admin.settings.updates.check_now": "Check now",
  "admin.settings.updates.automatic_updates": "Automatic updates",
  "admin.settings.updates.on": "on",
  "admin.settings.updates.off": "off",
  "admin.settings.updates.oculus_then_restarts_by_itself":
    "Oculus then restarts by itself, so staff may be signed out.",
  "admin.settings.updates.the_new_version_starts_the":
    "The new version starts the next time Oculus is restarted from your host's control panel.",
  "admin.settings.updates.until": "Until",
  "admin.settings.updates.the_window_must_start_and":
    "The window must start and end at different hours.",
  "admin.settings.updates.save": "Save",
  "admin.settings.updates.saving_asks_for_your_password":
    "Saving asks for your password and a code again.",
  "admin.settings.updates.this_server_is_running_running": "This server is running {running}",
  "admin.settings.updates.commit_name": "(commit {name})",
  "admin.settings.updates.it_updates_itself_from_git_hub":
    "It updates itself from GitHub about every 30 minutes",
  "admin.settings.updates.following_name": "following {name}",
  "admin.settings.updates.last_checked_checked_at": "Last checked: {checkedAt}.",
  "admin.settings.updates.the_last_update_commit_name_failed":
    "The last update (commit {name}) failed, so the site stays on its version. The details are in ~/oculus-update.log on the server.",
  "admin.settings.updates.database_version_database": "database version {database}",
  "admin.settings.updates.website_version_version_what": "website version {version}{what}",
  "admin.settings.updates.no_database_changes": "no database changes",
  "admin.settings.updates.n_database_changes":
    "{databaseChanges, plural, one {# database change} other {# database changes}}",
  "admin.settings.updates.running_commit_name": "{running} (commit {name})",
  "admin.settings.updates.latest_commit_name_with_changes":
    "{latest} (commit {name}), with {changes}",
  "admin.settings.updates.what_you_asked_at_requested_at":
    "{what}: you asked at {requestedAt}. The server's update job starts within 5 minutes and installs a newer version unless it changes the database (building it on this server if GitHub hasn't published its build yet). You can leave this page: the progress shows here, and you'll see a notice when it finishes the next time you sign in.",
  "admin.settings.updates.starting": "Starting…",
  "admin.settings.updates.downloading_the_new_version_from_git":
    "Downloading the new version from GitHub…",
  "admin.settings.updates.checking_the_package_s_signature_and":
    "Checking the package's signature and files…",
  "admin.settings.updates.unpacking_the_new_version_beside_the":
    "Unpacking the new version beside the running one…",
  "admin.settings.updates.backing_up_the_database": "Backing up the database…",
  "admin.settings.updates.applying_the_new_version_s_database":
    "Applying the new version's database changes…",
  "admin.settings.updates.switching_to_the_new_version": "Switching to the new version…",
  "admin.settings.updates.value_kb": "{value} KB",
  "admin.settings.updates.to_fixed_mb": "{toFixed} MB",
  "admin.settings.updates.a_development_build": "a development build",
  "admin.settings.updates.oculus_running_version": "Oculus {runningVersion}",
  "admin.settings.updates.this_server_is_running_running_2": "This server is running {running}.",
  "admin.settings.updates.oculus_version_is_available_installing_it":
    "Oculus {version} is available. Installing it needs the updates folder set up below; on the desktop version, close Oculus and update its folder as docs/DESKTOP.md says.",
  "admin.settings.updates.updates_aren_t_set_up_on":
    "Updates aren't set up on this server yet. Set {variables} in the server's settings (the updates folder and your public signing keys at least), then restart Oculus. The deployment guide explains each one.",
  "admin.settings.updates.that_file_is_larger_than_oculus":
    "That file is larger than Oculus accepts for an update package.",
  "admin.settings.updates.oculus_restarts_by_itself_to_start":
    "Oculus restarts by itself to start the new version.",
  "admin.settings.updates.then_restart_oculus_from_your_host":
    "Then restart Oculus from your host's control panel to start the new version.",
  "admin.settings.updates.this_server_is_running_running_install":
    "This server is running {running}. Install a newer version from a signed update package.",
  "admin.settings.updates.oculus_isn_t_running_from_its":
    "Oculus isn't running from its updates folder, so an update couldn't start after a restart. Set the host's start command to: {name}",
  "admin.settings.updates.ready_to_install_oculus_version": "Ready to install: Oculus {version}",
  "admin.settings.updates.checked_and_signed_by_key_name":
    "Checked and signed by key {name}. Built {builtAt}; {files, number} files, {bytes}.",
  "admin.settings.updates.it_changes_the_database_n_changes":
    "It changes the database ({newMigrations, plural, one {# change} other {# changes}}). The database is backed up first; afterwards, going back means restoring that backup.",
  "admin.settings.updates.it_changes_the_database_n_changes_2":
    "It changes the database ({newMigrations, plural, one {# change} other {# changes}}), and backups before updates are turned off on this server.",
  "admin.settings.updates.npm_run_release_install": "npm run release -- install",
  "admin.settings.updates.this_server_isn_t_set_up":
    "This server isn't set up to change its database from here, so installing will be refused. Install this package on the server with {name}, or set OCULUS_UPDATE_MIGRATE_DATABASE_URL and OCULUS_UPDATE_WRITER_ROLE.",
  "admin.settings.updates.install_oculus_version_now": "Install Oculus {version} now?",
  "admin.settings.updates.staff_may_be_signed_out_while":
    "Staff may be signed out while it restarts. {restartText}",
  "admin.settings.updates.install_oculus_version": "Install Oculus {version}",
  "admin.settings.updates.zip": "zip",
  "admin.settings.updates.npm_run_release_pack": "npm run release -- pack",
  "admin.settings.updates.a_name_made_with_name2_and":
    "A {name} made with {name2} and signed with your signing key. Oculus refuses anything else.",
  "admin.settings.updates.go_back_to_oculus_version": "Go back to Oculus {version}",
  "admin.settings.updates.go_back_to_oculus_version_now": "Go back to Oculus {version} now?",
  "admin.settings.updates.go_back_to_version": "Go back to {version}",
  "admin.settings.updates.from_from": "(from {from})",
  "admin.settings.updates.updates_aren_t_set_up_on_2": "Updates aren't set up on this server.",
  "admin.settings.updates.this_is_a_development_build_which":
    "This is a development build, which has no version to compare with.",
  "admin.settings.updates.git_hub_couldn_t_be_reached": "GitHub couldn't be reached.",
  "admin.settings.updates.git_hub_didn_t_answer_as": "GitHub didn't answer as expected.",
  "admin.settings.updates.git_hub_asked_oculus_to_wait":
    "GitHub asked Oculus to wait. It tries again later.",
  "admin.settings.updates.git_hub_has_no_such_repository": "GitHub has no such repository.",
  "admin.settings.updates.git_hub_didn_t_answer_in": "GitHub didn't answer in time.",
  "admin.settings.updates.the_newest_release_doesn_t_carry":
    "The newest release doesn't carry a signed package.",
  "admin.settings.updates.the_newest_release_isn_t_signed":
    "The newest release isn't signed by a key this server trusts.",
  "admin.settings.updates.the_newest_release_s_signature_isn":
    "The newest release's signature isn't valid.",
  "admin.settings.updates.the_newest_release_s_signed_manifest":
    "The newest release's signed manifest is for another version.",
  "admin.settings.updates.the_newest_release_is_larger_than":
    "The newest release is larger than Oculus accepts.",
  "admin.settings.updates.git_hub_pointed_oculus_outside_git":
    "GitHub pointed Oculus outside GitHub, so it stopped.",
  "admin.settings.updates.git_hub_s_name_led_to":
    "GitHub's name led to an address that isn't public, so Oculus stopped.",
  "admin.settings.updates.it_last_looked_last_checked_at": "It last looked {lastCheckedAt}.",
  "admin.settings.updates.oculus_what_looks_for_newer_releases":
    "Oculus {what}looks for newer releases of {name} about every {intervalHours, plural, one {hour} other {# hours}}, and offers one only when it is signed by a key this server trusts. {what2}",
  "admin.settings.updates.the_last_check_failed_last_error": "The last check failed ({lastError}).",
  "admin.settings.updates.oculus_version": "Oculus {version}",
  "admin.settings.updates.name_is_available_built_built_at":
    "{name} is available, built {builtAt}. {what}",
  "admin.settings.updates.download_and_check_version": "Download and check {version}",
  "admin.settings.updates.automatic_updates_are_name_when_on":
    "Automatic updates are {name}. When on, a new release that doesn't change the database is downloaded, checked and installed in the hours you choose. {what} A release that changes the database is never installed automatically: it is downloaded and checked, and waits for {name2} on the server.",
  "admin.settings.updates.installed_oculus_version": "installed Oculus {version}.",
  "admin.settings.updates.downloaded_and_checked_oculus_version_which":
    "downloaded and checked Oculus {version}, which waits for the command on the server.",
  "admin.settings.updates.an_update_to_oculus_version_failed":
    "an update to Oculus {version} failed{what}",
  "admin.settings.updates.last_automatic_step_at_what": "Last automatic step, {at}: {what}",
  "admin.settings.updates.install_updates_automatically": "Install updates automatically",
  "admin.settings.updates.from_time_zone": "From ({timeZone})",
  "admin.settings.updates_card.a_new_version_is_ready": "A new version is ready",
  "admin.settings.updates_card.installing": "Installing…",
  "admin.settings.updates_card.install_update": "Install update",
  "admin.settings.updates_card.install_asks_whether_to_back":
    "Install asks whether to back up the database first, then installs. The site stays up while it works.",
  "admin.settings.updates_card.install_asks_whether_to_back_2":
    "Install asks whether to back up the database first, then for the database owner's password. The site stays up while it works.",
  "admin.settings.updates_card.see_what_s_new": "See what's new",
  "admin.settings.updates_card.what_this_update_brings": "What this update brings",
  "admin.settings.updates_card.close": "Close",
  "admin.settings.updates_card.no_database_changes": " · no database changes",
  "admin.settings.updates_card.the_changes": "The changes",
  "admin.settings.updates_card.back_up_the_database_first": "Back up the database first?",
  "admin.settings.updates_card.yes_back_up_first": "Yes, back up first",
  "admin.settings.updates_card.no_install_without_a_backup": "No, install without a backup.",
  "admin.settings.updates_card.this_update_changes_the_database":
    "This update changes the database, so only if you made a backup with your host just now.",
  "admin.settings.updates_card.this_update_doesn_t_change":
    "This update doesn't change the database.",
  "admin.settings.updates_card.i_made_a_backup_with":
    "I made a backup with my host just now (SiteGround: Site Tools › Security › Backups › Create).",
  "admin.settings.updates_card.cancel": "Cancel",
  "admin.settings.updates_card.continue": "Continue",
  "admin.settings.updates_card.n_improvements_and_fixes":
    "{count, plural, one {# improvement or fix} other {# improvements and fixes}}",
  "admin.settings.updates_card.no_database_changes_2": "no database changes",
  "admin.settings.updates_card.includes_n_database_changes":
    "includes {migrations, plural, one {# database change} other {# database changes}}",
  "admin.settings.updates_card.checked_checked_at": "checked {checkedAt}",
  "admin.settings.updates_card.commit_name": "Commit {name}",
  "admin.settings.updates_card.version_version_commit_name": "Version {version} (commit {name})",
  "admin.settings.updates_card.n_database_changes":
    "{databaseChanges, plural, one {# database change} other {# database changes}}",
  "admin.settings.updates_card.version_version_commit_name_n_improvements":
    "Version {version} (commit {name}) · {count, plural, one {# improvement or fix} other {# improvements and fixes}}{what}",
  "admin.settings.updates_card.and_more_more_too_many_to":
    "And {more} more, too many to list here.",
  "admin.settings.updates_card.name_recommended_oculus_saves_a_copy":
    "{name} (recommended). Oculus saves a copy of the database in the server's backups folder before anything changes; if the backup can't be made, nothing changes.",
  "admin.settings.updates_database.the_update_job_has_started":
    "The update job has started and is ready for the owner's password. This page updates by itself.",
  "admin.settings.updates_database.update_progress": "Update progress",
  "admin.settings.updates_database.updating": "Updating…",
  "admin.settings.updates_database.next": "Next",
  "admin.settings.updates_database.you_can_leave_this_page":
    "You can leave this page: the update keeps going, and you'll see how it went here and as a notice the next time you sign in. If a step fails, the site stays on its current version.",
  "admin.settings.updates_database.installing": "installing",
  "admin.settings.updates_database.no_backup_had_been_made": "No backup had been made by Oculus.",
  "admin.settings.updates_database.some_of_the_changes_may":
    "Some of the changes may already be in the database: before trying again, ask for help or restore that backup. ",
  "admin.settings.updates_database.the_server_holds_the_owner":
    "The server holds the owner's password in memory (never on disk) until the update job starts, at most 5 minutes after you asked, and then forgets it. You can leave this page: the progress shows here, and you'll see a notice when it finishes the next time you sign in.",
  "admin.settings.updates_database.the_update_job_refused_the":
    "The update job refused the owner's user name: that database user doesn't own Oculus's tables. Nothing changed. Ask again with the owner's user name.",
  "admin.settings.updates_database.too_many_wrong_passwords_the":
    "Too many wrong passwords: the install was withdrawn. Nothing changed.",
  "admin.settings.updates_database.the_database_refused_the_owner":
    "The database refused the owner's password, so nothing changed. Ask again with the right password.",
  "admin.settings.updates_database.the_update_job_didn_t":
    "The update job didn't start within 30 minutes of the request, so the password was forgotten and nothing changed. Check the host's scheduled jobs (cron), then ask again.",
  "admin.settings.updates_database.withdraw_their_request": "Withdraw their request",
  "admin.settings.updates_database.update": "Update…",
  "admin.settings.updates_database.update_with_the_database_changes":
    "Update with the database changes",
  "admin.settings.updates_database.oculus_doesn_t_back_up":
    "Oculus doesn't back up first, as you chose (you confirmed your host's own backup). It applies the changes as the database's owner and switches to the new version.",
  "admin.settings.updates_database.oculus_backs_up_the_database":
    "Oculus backs up the database first, then applies the changes as the database's owner and switches to the new version.",
  "admin.settings.updates_database.the_database_owner_s_user": "The database owner's user name",
  "admin.settings.updates_database.the_postgresql_user_that_ran":
    "The PostgreSQL user that ran Oculus's setup (on SiteGround, the one you made in Site Tools > Site > PostgreSQL), not the site's own database user.",
  "admin.settings.updates_database.the_database_owner_s_password": "The database owner's password",
  "admin.settings.updates_database.update_2": "Update",
  "admin.settings.updates_database.cancel": "Cancel",
  "admin.settings.updates_database.the_update_job_has_the":
    "The update job has the password and is installing. This page updates by itself.",
  "admin.settings.updates_database.the_database_refused_that_password":
    "The database refused that password. Type the owner's password again.",
  "admin.settings.updates_database.the_owner_s_password_again": "The owner's password again",
  "admin.settings.updates_database.send": "Send",
  "admin.settings.updates_database.withdraw": "Withdraw",
  "admin.settings.updates_database.this_server_couldn_t_hold":
    "This server couldn't hold the password for the update job, so keep this page open until the job takes it (the job starts within 5 minutes); then the password is forgotten and you can leave.",
  "admin.settings.updates_database.waiting_for_the_server_s":
    "Waiting for the server's update job to start. The password is handed to the server, which holds it in memory until the job takes it.",
  "admin.settings.updates_database.password_goes_to_job":
    "The owner's password goes to the server's update job (it starts within 5 minutes), is held only in memory until then, and is never stored unless you choose to remember it below. You don't need to keep this page open.",
  "admin.settings.updates_database.uses_saved_sign_in":
    "It uses the database owner's sign-in saved on this server (user {owner}), so you don't type it. You don't need to keep this page open.",
  "admin.settings.updates_database.remember_sign_in":
    "Remember the owner's sign-in on this server, so later database updates install without typing it",
  "admin.settings.updates_database.remember_risk":
    "Saved sealed with the server's secret key, never in the database. Anyone who gets into your hosting account's files could still open it and take full control of the database. You can forget it at any time on this tab.",
  "admin.settings.updates_database.asked_with_saved":
    "The update job will install it with the saved sign-in (it starts within 5 minutes, or at once where the host allows). This page updates by itself.",
  "admin.settings.updates_database.asked_waiting":
    "Asked at {at}; the update job takes it within about 5 minutes. The request lapses at {expires} if the job hasn't taken it by then. This page updates by itself.",
  "admin.settings.updates_database.asked_lapsed":
    "The install asked for at {at} lapsed at {expires} before the update job took it, so nothing changed. Install it again when you're ready.",
  "admin.settings.updates_database.saved_refused":
    "At {when} the update job couldn't use the saved owner's sign-in (it was forgotten, the server's secret key changed, the database refused it, or the database couldn't be reached; the update log on the server says which), so nothing changed. Install again to type the owner's password, or save the sign-in again first.",
  "admin.settings.updates_database.saved_sign_in_gone":
    "The saved owner's sign-in isn't there any more, or can't be opened. Type the owner's password instead, or save it again.",
  "admin.settings.updates_database.database_unreachable":
    "The database couldn't be reached to check the owner's password. Try again in a minute.",
  "admin.settings.updates_database.saved_sign_in_title": "Saved database owner sign-in",
  "admin.settings.updates_database.not_saved":
    "Not saved: database updates ask for the owner's password each time. You can save it so they don't.",
  "admin.settings.updates_database.save_sign_in_open": "Save the owner's sign-in…",
  "admin.settings.updates_database.save_explained":
    "Oculus checks the user name and password against the database first, and saves them only if they belong to the owner of Oculus's tables. Later database updates then install without asking for them.",
  "admin.settings.updates_database.save_sign_in": "Save",
  "admin.settings.updates_database.saved_since":
    "The database owner's sign-in (user {owner}) is saved on this server since {when}, so database updates install without typing it.",
  "admin.settings.updates_database.saved_does_not_open":
    "A sign-in for user {owner} is saved, but this server can't open it (its secret key changed). Forget it and save it again.",
  "admin.settings.updates_database.forget_sign_in": "Forget the saved sign-in",
  "admin.settings.updates_database.forget_confirm":
    "Forget it? Later database updates will ask for the owner's password again.",
  "admin.settings.updates_database.forget_yes": "Forget it",
  "admin.settings.updates_database.save_locked":
    "Too many wrong owner passwords: saving waits an hour. Check the owner's password in your host's database settings.",
  "admin.settings.updates_database.asked_again":
    "You will be asked for your own password and code again.",
  "admin.settings.updates_database.building_the_new_version": "building the new version",
  "admin.settings.updates_database.backing_up_the_database": "backing up the database",
  "admin.settings.updates_database.applying_the_database_changes": "applying the database changes",
  "admin.settings.updates_database.giving_the_site_s_database_user":
    "giving the site's database user its rights on the new tables",
  "admin.settings.updates_database.copying_the_admin_s_files_into":
    "copying the admin's files into the web folder",
  "admin.settings.updates_database.switching_to_the_new_version": "switching to the new version",
  "admin.settings.updates_database.the_update_job_is_ready_for":
    "The update job is ready for the owner's password.",
  "admin.settings.updates_database.building_the_new_version_2": "Building the new version…",
  "admin.settings.updates_database.backing_up_the_database_2": "Backing up the database…",
  "admin.settings.updates_database.applying_the_database_changes_2":
    "Applying the database changes…",
  "admin.settings.updates_database.switching_to_the_new_version_2": "Switching to the new version…",
  "admin.settings.updates_database.value_h_value2_min": "{value} h {value2} min",
  "admin.settings.updates_database.value_min_sec_s": "{value} min {sec} s",
  "admin.settings.updates_database.getting_the_new_version_ready": "Getting the new version ready",
  "admin.settings.updates_database.backing_up_the_database_3": "Backing up the database",
  "admin.settings.updates_database.applying_the_database_changes_3":
    "Applying the database changes",
  "admin.settings.updates_database.giving_the_site_s_database_user_2":
    "Giving the site's database user its rights",
  "admin.settings.updates_database.copying_the_admin_s_files_into_2":
    "Copying the admin's files into place",
  "admin.settings.updates_database.switching_to_the_new_version_3": "Switching to the new version",
  "admin.settings.updates_database.commit_name": "commit {name}",
  "admin.settings.updates_database.version_version_commit_name":
    "version {version} (commit {name})",
  "admin.settings.updates_database.installing_target": "Installing {target}",
  "admin.settings.updates_database.started_started_now_ago": "Started {started}, {now} ago",
  "admin.settings.updates_database.done_what": "Done{what}",
  "admin.settings.updates_database.working_what": "Working… {what}",
  "admin.settings.updates_database.no_sign_of_life_from_the":
    "No sign of life from the update job for {now}: it may have stopped. If nothing changes within a few minutes, look at ~/oculus-update.log on the server.",
  "admin.settings.updates_database.it_took_at": "(it took {at})",
  "admin.settings.updates_database.the_update": "The update",
  "admin.settings.updates_database.the_database_update": "The database update",
  "admin.settings.updates_database.to_version_version": "to version {version}",
  "admin.settings.updates_database.what_what2_commit_commit_was_installed":
    "{what}{what2} (commit {commit}) was installed at {at}{took}.",
  "admin.settings.updates_database.the_backup_made_first_is_name":
    "The backup made first is {name}.",
  "admin.settings.updates_database.what_commit_commit_stopped_at_at":
    "{what} (commit {commit}) stopped at {at} while {step}, so the site stays on its version.",
  "admin.settings.updates_database.the_database_was_backed_up_first":
    "The database was backed up first, in {name}.",
  "admin.settings.updates_database.what_the_details_are_in_oculus":
    "{what}The details are in ~/oculus-update.log on the server.",
  "admin.settings.updates_database.nobody_sent_the_owner_s_password":
    "Nobody sent the owner's password in time, so the install asked for at {at} was withdrawn. Nothing changed.",
  "admin.settings.updates_database.the_install_was_withdrawn_at_at":
    "The install was withdrawn at {at} after too many wrong passwords (or because the server's settings name no database user). Nothing changed.",
  "admin.settings.updates_database.the_install_was_withdrawn_at_at_2":
    "The install was withdrawn at {at}. Nothing changed.",
  "admin.settings.updates_database.the_database_was_backed_up_first_2":
    "the database was backed up first, in {backup}",
  "admin.settings.updates_database.the_install_of_commit_commit_stopped":
    "The install of commit {commit} stopped without finishing (last heard from at {at}{what}). The details are in ~/oculus-update.log on the server.",
  "admin.settings.updates_database.the_server_stopped_holding_the_owner":
    "The server stopped holding the owner's password (at {at}) before the update job took it, so nothing changed. Ask again.",
  "admin.settings.updates_database.that_database_user_doesn_t_own":
    "That database user doesn't own Oculus's tables. Give the owner's user name (the one that ran setup), and its password.",
  "admin.settings.updates_database.too_many_wrong_passwords_the_install":
    "Too many wrong passwords: the install was withdrawn. Ask again when you have the owner's password.",
  "admin.settings.updates_database.the_install_request_is_no_longer":
    "The install request is no longer waiting (it lapsed after 30 minutes, or someone withdrew or replaced it). Ask again.",
  "admin.settings.updates_database.that_update_isn_t_the_one":
    "That update isn't the one waiting any more. Reload the page and look again.",
  "admin.settings.updates_database.for_installing_a_database_update":
    "For installing a database update",
  "admin.settings.updates_database.n_changes":
    "{migrations, plural, one {# change} other {# changes}}",
  "admin.settings.updates_database.this_update_changes_the_database_changes":
    "This update changes the database ({changes}), so it needs the database owner's password. You can also install it over SSH with {name}.",
  "admin.settings.updates_database.version_version": "version {version}",
  "admin.settings.updates_database.a_newer_version_what_commit_name":
    "A newer version ({what}commit {name}) changes the database ({changes}), so it waits for you. Update it here with the database owner's password, or over SSH with {name2}.",
  "admin.settings.updates_database.another_system_manager_asked_for_this":
    "Another system manager asked for this install at {at}; it waits for their password until {expiresAt}.",
  "admin.settings.updates_database.what_if_anything_fails_the_site":
    "{what} If anything fails, the site stays on its version. {what2} {what3}",
  "admin.settings.updates_database.i_made_a_backup_with_my":
    "I made a backup with my host just now (SiteGround: Site Tools > Security > Backups > Create). Only needed when Oculus can't back up the database itself; without it, the update then stops before changing anything.",
  "admin.settings.updates_database.for_saving_the_database_owner_s":
    "For saving the database owner's sign-in",
  "admin.settings.updates_database.seconds": "{sec} s",
  "admin.shares.shared_with_site.title": "Title",
  "admin.shares.shared_with_site.kind": "Kind",
  "admin.shares.shared_with_site.from": "From",
  "admin.shares.shared_with_site.offered": "Offered",
  "admin.shares.shared_with_site.actions": "Actions",
  "admin.shares.shared_with_site.its_home_site_doesn_t":
    "Its home site doesn't show it publicly now, so this site doesn't either. You can still remove it.",
  "admin.shares.shared_with_site.not_shown": "Not shown",
  "admin.shares.shared_with_site.load_the_list_again": "Load the list again",
  "admin.shares.shared_with_site.loading_the_items_shared_with":
    "Loading the items shared with this site…",
  "admin.shares.shared_with_site.waiting_for_your_answer": "Waiting for your answer",
  "admin.shares.shared_with_site.no_offers_are_waiting": "No offers are waiting.",
  "admin.shares.shared_with_site.an_accepted_item_shows_on":
    "An accepted item shows on this site what its home site shows, now and later: a change or a file its home site adds afterwards appears here too, without asking again.",
  "admin.shares.shared_with_site.shared_with_this_site": "Shared with this site",
  "admin.shares.shared_with_site.nothing_is_shared_with_this":
    "Nothing is shared with this site yet.",
  "admin.shares.shared_with_site.only_people_who_can_see":
    "Only people who can see the whole of this site's catalog see the items shared with it.",
  "admin.shares.shared_with_site.remove_this_item_from_the": "Remove this item from the site?",
  "admin.shares.shared_with_site.back_to_shared_items": "Back to shared items",
  "admin.shares.shared_with_site.loading_the_shared_item": "Loading the shared item…",
  "admin.shares.shared_with_site.shared_item_not_found": "Shared item not found",
  "admin.shares.shared_with_site.there_is_no_such_shared":
    "There is no such shared item, or it isn't shared with this site any more.",
  "admin.shares.shared_with_site.read_only_this_is_what":
    "Read-only: this is what its home site's public pages show. Only its home site can change it.",
  "admin.shares.shared_with_site.its_public_pages_show_no":
    "Its public pages show no other fields.",
  "admin.shares.shared_with_site.that_offer_isn_t_open_any":
    "That offer isn't open any more: its home site may have withdrawn it.",
  "admin.shares.shared_with_site.that_item_isn_t_shared_with":
    "That item isn't shared with this site any more: its home site may have withdrawn it.",
  "admin.shares.shared_with_site.that_share_had_already_ended": "That share had already ended.",
  "admin.shares.shared_with_site.accepted_the_item_is_now_listed":
    "Accepted. The item is now listed under Shared with this site.",
  "admin.shares.shared_with_site.declined_the_other_site_sees_that":
    "Declined. The other site sees that you said no.",
  "admin.shares.shared_with_site.removed_this_site_no_longer_shows":
    "Removed. This site no longer shows the item.",
  "admin.shares.shared_with_site.withdrawn": "Withdrawn.",
  "admin.shares.shared_with_site.the_list_couldn_t_be_loaded":
    "The list couldn't be loaded. {problem}",
  "admin.shares.shared_with_site.to_be_offered_items_give_the":
    "To be offered items, give the other site this site's ID, {siteId}, and this organization's ID, {organizationId}.",
  "admin.shares.shared_with_site.offers_waiting_for_an_answer": "Offers waiting for an answer",
  "admin.shares.shared_with_site.accept_share": "Accept {share}",
  "admin.shares.shared_with_site.decline_share": "Decline {share}",
  "admin.shares.shared_with_site.items_shared_with_this_site": "Items shared with this site",
  "admin.shares.shared_with_site.remove_the_hidden_item_offered_offered":
    "Remove the hidden item offered {offeredAt} (share {id})",
  "admin.shares.shared_with_site.remove_title": "Remove {title}",
  "admin.shares.shared_with_site.shared_items": "shared items",
  "admin.shares.shared_with_site.items_other_sites_have_shared_with":
    "Items other sites have shared with {siteName}. They stay their home site's: you see what its public pages show, read-only.",
  "admin.shares.shared_with_site.remove": "Remove",
  "admin.shares.shared_with_site.what_stops_showing_here_its_home":
    "{what} stops showing here. Its home site keeps it; to show it again, they would offer it again.",
  "admin.shares.shared_with_site.the_item_couldn_t_be_loaded":
    "The item couldn't be loaded. {problem}",
  "admin.shares.shared_with_site.kind_shared_by_item": "{kind} shared by {item}.",
  "admin.shares.sharing_panel.sharing_with_other_sites": "Sharing with other sites",
  "admin.shares.sharing_panel.another_site_of_this_organization":
    "Another site, of this organization or another one, can show this record read-only once its manager accepts. It sees only what the public site shows: never staff-only fields, notes or history.",
  "admin.shares.sharing_panel.stop_sharing_with_that_site": "Stop sharing with that site?",
  "admin.shares.sharing_panel.loading_the_sites_it_is": "Loading the sites it is shared with…",
  "admin.shares.sharing_panel.it_isn_t_offered_or": "It isn't offered or shared to any other site.",
  "admin.shares.sharing_panel.none_of_the_shares_shown":
    "None of the shares shown so far are open. Show more to see older ones.",
  "admin.shares.sharing_panel.sites_it_is_offered_or": "Sites it is offered or shared to",
  "admin.shares.sharing_panel.shown_so_far": " shown so far",
  "admin.shares.sharing_panel.offer_to_another_site": "Offer to another site",
  "admin.shares.sharing_panel.ask_the_other_site_s":
    "Ask the other site's manager for their site ID and organization ID. They find both on their site's \"Shared with this site\" page.",
  "admin.shares.sharing_panel.organization_id": "Organization ID",
  "admin.shares.sharing_panel.site_id": "Site ID",
  "admin.shares.sharing_panel.offer_this_record": "Offer this record",
  "admin.shares.sharing_panel.only_a_published_record_can":
    "Only a published record can be offered to another site.",
  "admin.shares.sharing_panel.there_is_no_such_site_under":
    "There is no such site under that organization, or it is this record's own site. Check both IDs with the other site's manager.",
  "admin.shares.sharing_panel.this_record_is_already_offered_or":
    "This record is already offered or shared to that site.",
  "admin.shares.sharing_panel.only_a_published_record_can_be":
    "Only a published record can be offered. Publish it first.",
  "admin.shares.sharing_panel.that_site_already_has_100_offers":
    "That site already has 100 offers from your organization waiting for an answer. Ask its manager to answer some, or withdraw some from their records.",
  "admin.shares.sharing_panel.that_site_declined_this_record_in":
    "That site declined this record in the last 30 days. You can offer it again after that.",
  "admin.shares.sharing_panel.a_site_of_this_organization_site":
    "A site of this organization (site ID {targetSiteId})",
  "admin.shares.sharing_panel.a_site_of_another_organization_site":
    "A site of another organization (site ID {targetSiteId}, organization ID {targetOrganizationId})",
  "admin.shares.sharing_panel.paste_the_organization_id_the_other":
    "Paste the organization ID the other site's manager gave you.",
  "admin.shares.sharing_panel.paste_the_site_id_the_other":
    "Paste the site ID the other site's manager gave you.",
  "admin.shares.sharing_panel.offered_the_other_site_s_manager":
    "Offered. The other site's manager can now accept or decline it.",
  "admin.shares.sharing_panel.withdrawn_that_site_no_longer_shows":
    "Withdrawn. That site no longer shows this record.",
  "admin.shares.sharing_panel.that_share_had_already_ended": "That share had already ended.",
  "admin.shares.sharing_panel.withdraw": "Withdraw",
  "admin.shares.sharing_panel.what_stops_showing_this_record_at":
    "{what} stops showing this record at once. To share it again, offer it again.",
  "admin.shares.sharing_panel.the_sharing_list_couldn_t_be":
    "The sharing list couldn't be loaded. {problem}",
  "admin.shares.sharing_panel.state_offered_offered_at": "{state} · offered {offeredAt}",
  "admin.shares.sharing_panel.withdraw_from_share": "Withdraw from {share}",
  "admin.shares.sharing_panel.earlier_shares_ended_number_what":
    "Earlier shares ({ended, number}{what})",
  "admin.shares.site_showings_panel.show_on_these_sites": "Show on these sites",
  "admin.shares.site_showings_panel.a_published_record_always_shows":
    "A published record always shows on its home site. Tick other sites of this organization to show it there too, as the public sees it here: never staff-only fields. Unpublishing it takes it off every site.",
  "admin.shares.site_showings_panel.loading_the_sites_it_shows": "Loading the sites it shows on…",
  "admin.shares.site_showings_panel.only_a_published_record_is":
    "Only a published record is shown on other sites. Publish it first.",
  "admin.shares.site_showings_panel.sites_this_record_shows_on": "Sites this record shows on",
  "admin.shares.site_showings_panel.home_site_always_shown": " (home site, always shown)",
  "admin.shares.site_showings_panel.a_published_record_always_shows_on":
    "A published record always shows on its home site.",
  "admin.shares.site_showings_panel.shown_on_site_its_visitors_see":
    "Shown on {site}. Its visitors see it as this site's visitors do.",
  "admin.shares.site_showings_panel.no_longer_shown_on_site": "No longer shown on {site}.",
  "admin.shares.site_showings_panel.the_list_of_sites_couldn_t":
    "The list of sites couldn't be loaded. {problem}",
  "admin.shares.site_showings_panel.shown_since_shown_at": "Shown since {shownAt}",
  "admin.shares.model.offered_waiting_for_an_answer": "Offered, waiting for an answer",
  "admin.shares.model.shared": "Shared",
  "admin.shares.model.declined": "Declined",
  "admin.shares.model.withdrawn": "Withdrawn",
  "admin.shares.model.removed_by_the_other_site": "Removed by the other site",
  "admin.shares.model.ended_the_item_was_deleted": "Ended: the item was deleted",
  "admin.shares.model.ended_the_item_moved_to_that": "Ended: the item moved to that site",
  "admin.shares.model.an_item_not_shown_to_the": "An item not shown to the public right now",
  "admin.shares.paging.that_s_all_of_them": "That's all of them.",
  "admin.shares.paging.showing_added_more_what_what2": "Showing {added} more {what}.{what2}",
  "admin.shares.paging.none_of_the_next_what_can":
    "None of the next {what} can be shown here. Show more looks further.",
  "admin.shares.paging.no_more_what_to_show": "No more {what} to show.",
  "admin.shares.show_more.more_what_couldn_t_be_loaded":
    "More {what} couldn't be loaded. {problem}",
  "admin.shares.show_more.show_more_what": "Show more {what}",
  "admin.sitedesign.exhibits_tab.exhibit": "Exhibit",
  "admin.sitedesign.exhibits_tab.no_pages_yet": "No pages yet.",
  "admin.sitedesign.exhibits_tab.plain_text_shown_on_the":
    "Plain text, shown on the cover under its title.",
  "admin.sitedesign.exhibits_tab.a_page_that_is_gone": "A page that is gone",
  "admin.sitedesign.field_display.loading": "Loading…",
  "admin.sitedesign.field_display.fields_shown": "Fields shown",
  "admin.sitedesign.field_display.turn_a_field_off_to":
    "Turn a field off to leave it out of this site's public pages and the data they send. Staff-only fields are never shown and aren't listed here; the rights statement always shows.",
  "admin.sitedesign.field_display.no_template_has_a_public": "No template has a public field yet.",
  "admin.sitedesign.field_display.fields_saved_in_the_draft":
    "Fields saved in the draft. Publish to show the change.",
  "admin.sitedesign.field_display.save_fields_shown": "Save fields shown",
  "admin.sitedesign.field_display.field_always_shown": "{field} (always shown)",
  "admin.sitedesign.headers_footers_tab.loading": "Loading…",
  "admin.sitedesign.headers_footers_tab.headers_and_footers": "Headers and Footers",
  "admin.sitedesign.headers_footers_tab.this_site_has_one_header":
    "This site has one header and one footer, shown on every public page. A record shows in a link only while it is public on this site.",
  "admin.sitedesign.headers_footers_tab.notice": "Notice",
  "admin.sitedesign.headers_footers_tab.notice_text": "Notice text",
  "admin.sitedesign.headers_footers_tab.starts": "Starts",
  "admin.sitedesign.headers_footers_tab.ends": "Ends",
  "admin.sitedesign.headers_footers_tab.item_page_tabs": "Item page parts",
  "admin.sitedesign.headers_footers_tab.type": "'{'type'}'",
  "admin.sitedesign.headers_footers_tab.first_tab": "First part",
  "admin.sitedesign.headers_footers_tab.usually_about_this_type": "Usually: About this '{'type'}'",
  "admin.sitedesign.headers_footers_tab.second_tab": "Last part",
  "admin.sitedesign.headers_footers_tab.usually_technical_details": "Usually: Technical details",
  "admin.sitedesign.headers_footers_tab.no_blocks_yet": "No blocks yet.",
  "admin.sitedesign.headers_footers_tab.move_up": "Move up",
  "admin.sitedesign.headers_footers_tab.move_down": "Move down",
  "admin.sitedesign.headers_footers_tab.remove": "Remove",
  "admin.sitedesign.headers_footers_tab.add_to_the_header": "Add to the header",
  "admin.sitedesign.headers_footers_tab.add_to_the_footer": "Add to the footer",
  "admin.sitedesign.headers_footers_tab.header_and_footer_saved_in":
    "Header and footer saved in the draft. Publish to show them.",
  "admin.sitedesign.headers_footers_tab.save_header_and_footer": "Save header and footer",
  "admin.sitedesign.headers_footers_tab.header": "Header",
  "admin.sitedesign.headers_footers_tab.footer": "Footer",
  "admin.sitedesign.headers_footers_tab.shown_on_every_public_page_under":
    "Shown on every public page, under the site's name and logo.",
  "admin.sitedesign.headers_footers_tab.shown_at_the_foot_of_every":
    "Shown at the foot of every public page, with the footer menu.",
  "admin.sitedesign.headers_footers_tab.this_computer_s_time_zone": "this computer's time zone",
  "admin.sitedesign.headers_footers_tab.a_short_notice_shown_above_the":
    "A short notice shown above the header on every public page from its start until its end, such as a closure. Times are in {timeZoneName}. Leave all three empty for no notice.",
  "admin.sitedesign.headers_footers_tab.the_names_of_the_two_tabs":
    "The names of two of the parts that fold on each item's page. Leave a box empty for the usual name. In the first, {what} stands for the item's type, such as photograph or letter.",
  "admin.sitedesign.headers_footers_tab.part_block_value_type": "{part} block {value}: {type}",
  "admin.sitedesign.header_picture.title": "Header picture",
  "admin.sitedesign.header_picture.help":
    "The picture at the top of every public page. New sites start with the falling icons.",
  "admin.sitedesign.header_picture.kind": "What it is",
  "admin.sitedesign.header_picture.kind_icons": "Falling icons",
  "admin.sitedesign.header_picture.kind_image": "A picture",
  "admin.sitedesign.header_picture.kind_color": "A plain color",
  "admin.sitedesign.header_picture.kind_none": "Nothing",
  "admin.sitedesign.header_picture.image": "The picture",
  "admin.sitedesign.header_picture.no_images":
    "This site has no pictures yet. Add one under Media, then choose it here.",
  "admin.sitedesign.header_picture.open_media": "Open Media",
  "admin.sitedesign.header_picture.decorative": "It is only decoration",
  "admin.sitedesign.header_picture.description": "What the picture shows",
  "admin.sitedesign.header_picture.description_help": "Read aloud to people who can't see it.",
  "admin.sitedesign.header_picture.color": "Color",
  "admin.sitedesign.header_picture.height": "Height on a computer: {n} pixels",
  "admin.sitedesign.header_picture.phone_height": "Height on a phone: {n} pixels",
  "admin.sitedesign.header_picture.place": "Where it goes",
  "admin.sitedesign.header_picture.place_above": "Above the menu",
  "admin.sitedesign.header_picture.place_behind": "Behind the menu",
  "admin.sitedesign.header_picture.place_below": "Below the menu",
  "admin.sitedesign.header_picture.width": "How wide",
  "admin.sitedesign.header_picture.width_screen": "The whole screen",
  "admin.sitedesign.header_picture.width_page": "As wide as the page",
  "admin.sitedesign.header_picture.preview": "How it will look",
  "admin.sitedesign.header_picture.on_computer": "Computer",
  "admin.sitedesign.header_picture.on_phone": "Phone",
  "admin.sitedesign.header.arrange": "Move, add or take out what is in the header",
  "admin.sitedesign.header.elements": "Header elements",
  "admin.sitedesign.header.elements_help":
    "The menu always stays. Everything without a lock can go. Open the header in the builder for its spacing, colors and links.",
  "admin.sitedesign.header.menu_locked":
    "The menu is always in the header. You can move it, but not remove it.",
  "admin.sitedesign.header.words": "Words: {name}",
  "admin.sitedesign.header.add_to": "Add to the header",
  "admin.sitedesign.header.logo_and_name": "Logo and site name",
  "admin.sitedesign.header.site_name": "Site name",
  "admin.sitedesign.header.search_box": "Search box",
  "admin.sitedesign.header.text": "Text",
  "admin.sitedesign.header.button": "Button",
  "admin.sitedesign.header.new_text": "Write your words here",
  "admin.sitedesign.header.new_button": "Visit us",
  "admin.sitedesign.arrange.help": "Drag the dots, or press the up and down arrow keys on them.",
  "admin.sitedesign.arrange.drag": "Drag {name}",
  "admin.sitedesign.arrange.up": "Move up: {name}",
  "admin.sitedesign.arrange.down": "Move down: {name}",
  "admin.sitedesign.arrange.locked": "Locked",
  "admin.sitedesign.arrange.why_locked": "Locked: why {name} always stays",
  "admin.sitedesign.arrange.remove": "Remove",
  "admin.sitedesign.arrange.remove_label": "Remove {name}",
  "admin.sitedesign.arrange.moved": "{name} is now {place} of {count}.",
  "admin.sitedesign.arrange.removed": "{name} was taken out.",
  "admin.sitedesign.headers_footers_tab.a_new_part_block": "A new {part} block",
  "admin.sitedesign.links.label": "Label",
  "admin.sitedesign.links.goes_to": "Goes to",
  "admin.sitedesign.links.the_page": "The page",
  "admin.sitedesign.links.choose_a_page": "Choose a page",
  "admin.sitedesign.links.the_site_s_home_page": "The site's home page",
  "admin.sitedesign.links.one_of_the_site_s_pages": "One of the site's pages",
  "admin.sitedesign.links.a_record": "A record",
  "admin.sitedesign.links.a_search": "A search",
  "admin.sitedesign.links.a_web_address": "A web address",
  "admin.sitedesign.links.the_record_s_id": "The record's ID",
  "admin.sitedesign.links.search_for": "Search for",
  "admin.sitedesign.links.web_address_https": "Web address (https://…)",
  "admin.sitedesign.media_tab.add_an_image": "Add an image",
  "admin.sitedesign.media_tab.images_for_this_site_s":
    "Images for this site's own pages, such as banners: PNG, JPEG or WebP, up to 5 MB. Describe each in words for people who can't see it. Images are added and removed at once; they aren't part of the draft.",
  "admin.sitedesign.media_tab.a_new_image": "A new image",
  "admin.sitedesign.media_tab.image": "Image",
  "admin.sitedesign.media_tab.what_the_image_shows_in": "What the image shows, in words",
  "admin.sitedesign.media_tab.adding": "Adding…",
  "admin.sitedesign.media_tab.add_image": "Add image",
  "admin.sitedesign.media_tab.this_site_s_images": "This site's images",
  "admin.sitedesign.media_tab.loading": "Loading…",
  "admin.sitedesign.media_tab.no_images_yet": "No images yet.",
  "admin.sitedesign.media_tab.this_image_failed_the_virus":
    "This image failed the virus check and isn't shown.",
  "admin.sitedesign.media_tab.this_image_is_being_checked":
    "This image is being checked for viruses.",
  "admin.sitedesign.media_tab.remove_this_image_pages_that":
    "Remove this image? Pages that show it will stop showing it.",
  "admin.sitedesign.media_tab.remove_it": "Remove it",
  "admin.sitedesign.media_tab.keep_it": "Keep it",
  "admin.sitedesign.media_tab.change_description": "Change description",
  "admin.sitedesign.media_tab.remove": "Remove",
  "admin.sitedesign.media_tab.the_image_s_description": "The image's description",
  "admin.sitedesign.media_tab.save_description": "Save description",
  "admin.sitedesign.media_tab.cancel": "Cancel",
  "admin.sitedesign.media_tab.bytes_bytes": "{bytes} bytes",
  "admin.sitedesign.media_tab.to_fixed_kb": "{toFixed} KB",
  "admin.sitedesign.media_tab.to_fixed_mb": "{toFixed} MB",
  "admin.sitedesign.media_tab.image_added": "Image added.",
  "admin.sitedesign.media_tab.description_saved": "Description saved.",
  "admin.sitedesign.media_tab.media_type_width_height_pixels_item":
    "{mediaType}, {width} × {height} pixels, {item}",
  "admin.sitedesign.menus_tab.loading": "Loading…",
  "admin.sitedesign.menus_tab.menus": "Menus",
  "admin.sitedesign.menus_tab.each_link_has_a_label":
    "Each link has a label people see and where it goes. A record shows in the menu only while it is public on this site.",
  "admin.sitedesign.menus_tab.no_links_yet": "No links yet.",
  "admin.sitedesign.menus_tab.move_up": "Move up",
  "admin.sitedesign.menus_tab.move_down": "Move down",
  "admin.sitedesign.menus_tab.remove": "Remove",
  "admin.sitedesign.menus_tab.add_a_link_to_the": "Add a link to the main menu",
  "admin.sitedesign.menus_tab.add_a_link_to_the_2": "Add a link to the footer menu",
  "admin.sitedesign.menus_tab.menus_saved_in_the_draft":
    "Menus saved in the draft. Publish to show them.",
  "admin.sitedesign.menus_tab.save_menus": "Save menus",
  "admin.sitedesign.menus_tab.main_menu": "Main menu",
  "admin.sitedesign.menus_tab.footer_menu": "Footer menu",
  "admin.sitedesign.menus_tab.shown_in_the_header_of_every":
    "Shown in the header of every public page, in this order.",
  "admin.sitedesign.menus_tab.shown_in_the_footer_of_every":
    "Shown in the footer of every public page, in this order.",
  "admin.sitedesign.menus_tab.link_index": "link {index}",
  "admin.sitedesign.menus_tab.a_menu_holds_at_most_max":
    "A menu holds at most {MAX_MENU_ITEMS, number} links.",
  "admin.sitedesign.news_events_tabs.keep_it": "Keep it",
  "admin.sitedesign.news_events_tabs.delete": "Delete",
  "admin.sitedesign.news_events_tabs.loading": "Loading…",
  "admin.sitedesign.news_events_tabs.news": "News",
  "admin.sitedesign.news_events_tabs.posts_shown_at_this_site":
    "Posts shown at this site's /news, newest first. A post is saved on its own; only published ones are on the public site.",
  "admin.sitedesign.news_events_tabs.no_news_yet": "No news yet.",
  "admin.sitedesign.news_events_tabs.published": "Published",
  "admin.sitedesign.news_events_tabs.draft": "Draft",
  "admin.sitedesign.news_events_tabs.edit": "Edit",
  "admin.sitedesign.news_events_tabs.write_a_post": "Write a post",
  "admin.sitedesign.news_events_tabs.a_new_post": "A new post",
  "admin.sitedesign.news_events_tabs.edit_the_post": "Edit the post",
  "admin.sitedesign.news_events_tabs.title": "Title",
  "admin.sitedesign.news_events_tabs.address": "Address",
  "admin.sitedesign.news_events_tabs.after_news_lower_case_letters":
    "After /news/: lower-case letters, digits and hyphens, such as opening-hours.",
  "admin.sitedesign.news_events_tabs.date": "Date",
  "admin.sitedesign.news_events_tabs.written_2026_12_01": "Written 2026-12-01.",
  "admin.sitedesign.news_events_tabs.text": "Text",
  "admin.sitedesign.news_events_tabs.plain_text_leave_a_blank":
    "Plain text. Leave a blank line between paragraphs.",
  "admin.sitedesign.news_events_tabs.shown": "Shown",
  "admin.sitedesign.news_events_tabs.save_the_post": "Save the post",
  "admin.sitedesign.news_events_tabs.cancel": "Cancel",
  "admin.sitedesign.news_events_tabs.post_saved": "Post saved.",
  "admin.sitedesign.news_events_tabs.events": "Events",
  "admin.sitedesign.news_events_tabs.no_events_yet": "No events yet.",
  "admin.sitedesign.news_events_tabs.add_an_event": "Add an event",
  "admin.sitedesign.news_events_tabs.a_new_event": "A new event",
  "admin.sitedesign.news_events_tabs.edit_the_event": "Edit the event",
  "admin.sitedesign.news_events_tabs.starts": "Starts",
  "admin.sitedesign.news_events_tabs.ends": "Ends",
  "admin.sitedesign.news_events_tabs.place_optional": "Place (optional)",
  "admin.sitedesign.news_events_tabs.description_optional": "Description (optional)",
  "admin.sitedesign.news_events_tabs.save_the_event": "Save the event",
  "admin.sitedesign.news_events_tabs.other_sites_events": "Other sites' events",
  "admin.sitedesign.news_events_tabs.the_published_coming_events_of":
    "The published, coming events of every other site on this server. Importing one makes a copy this site owns and can change; nothing stays linked.",
  "admin.sitedesign.news_events_tabs.show_other_sites_events": "Show other sites' events",
  "admin.sitedesign.news_events_tabs.no_other_site_has_coming": "No other site has coming events.",
  "admin.sitedesign.news_events_tabs.draft_not_shown_on_the_public":
    "Draft: not shown on the public site",
  "admin.sitedesign.news_events_tabs.delete_props_for_good": "Delete {props} for good",
  "admin.sitedesign.news_events_tabs.post_title": "Post: {title}",
  "admin.sitedesign.news_events_tabs.date_news_slug_what": "{date} · /news/{slug} · {what}",
  "admin.sitedesign.news_events_tabs.event_saved": "Event saved.",
  "admin.sitedesign.news_events_tabs.title_imported_as_a_draft_of":
    "{title} imported as a draft of this site's own.",
  "admin.sitedesign.news_events_tabs.events_shown_at_this_site_s":
    "Events shown at this site's /events while they haven't ended, soonest first. Times are in {timeZone} here; the public site shows them in your organization's time zone.",
  "admin.sitedesign.news_events_tabs.event_title": "Event: {title}",
  "admin.sitedesign.news_events_tabs.another_site": "another site",
  "admin.sitedesign.news_events_tabs.imported_from_site": "imported from {site}",
  "admin.sitedesign.news_events_tabs.import_title": "Import {title}",
  "admin.sitedesign.open_site.view_the_site_with_the": "View the site with the edit bar",
  "admin.sitedesign.open_site.this_site_has_no_public_address":
    "This site has no public address yet, so it can't be opened. A system manager gives it one under System settings › Sites.",
  "admin.sitedesign.open_site.something_went_wrong_try_again": "Something went wrong. Try again.",
  "admin.sitedesign.open_site.your_browser_didn_t_open_a":
    "Your browser didn't open a new tab. Allow pop-ups for Oculus and try again.",
  "admin.sitedesign.page_editor.powered_by_oculus": "Powered by Oculus",
  "admin.sitedesign.page_editor.headers_and_footers": "Headers and Footers",
  "admin.sitedesign.page_editor.back_to_pages": "Back to Pages",
  "admin.sitedesign.page_editor.edit_page": "Edit page",
  "admin.sitedesign.page_editor.only_this_site_s_managers":
    "Only this site's managers and system managers can edit its pages.",
  "admin.sitedesign.page_editor.loading": "Loading…",
  "admin.sitedesign.page_editor.this_page_isn_t_there":
    "This page isn't there any more: it may have been removed.",
  "admin.sitedesign.page_editor.the_page": "The page",
  "admin.sitedesign.page_editor.title": "Title",
  "admin.sitedesign.page_editor.this_page_has_no_blocks": "This page has no blocks yet.",
  "admin.sitedesign.page_editor.done": "Done",
  "admin.sitedesign.page_editor.edit": "Edit",
  "admin.sitedesign.page_editor.move_up": "Move up",
  "admin.sitedesign.page_editor.move_down": "Move down",
  "admin.sitedesign.page_editor.remove": "Remove",
  "admin.sitedesign.page_editor.a_new_block": "A new block",
  "admin.sitedesign.page_editor.add_the_block": "Add the block",
  "admin.sitedesign.page_editor.page_saved_in_the_draft":
    "Page saved in the draft. Publish the design to show it.",
  "admin.sitedesign.page_editor.save_the_page": "Save the page",
  "admin.sitedesign.pages_tab.move_up": "Move up",
  "admin.sitedesign.pages_tab.move_down": "Move down",
  "admin.sitedesign.pages_tab.remove": "Remove",
  "admin.sitedesign.pages_tab.a_new_block": "A new block",
  "admin.sitedesign.pages_tab.add_the_block": "Add the block",
  "admin.sitedesign.pages_tab.loading": "Loading…",
  "admin.sitedesign.pages_tab.pages": "Pages",
  "admin.sitedesign.pages_tab.the_site_s_own_pages":
    "The site's own pages, such as About us or Visit. Each has an address on the site, such as /about. An image shows on the public page only while its record is public on this site.",
  "admin.sitedesign.pages_tab.standard_at": "{address} · Standard page, always kept",
  "admin.sitedesign.pages_tab.standard_address":
    "This is a standard page, so its address stays the same.",
  "admin.sitedesign.pages_tab.edit_as_on_the_site": "Edit as on the site",
  "admin.sitedesign.pages_tab.edit": "Edit",
  "admin.sitedesign.pages_tab.this_page_needs_fixing_choose":
    "This page needs fixing: choose Edit.",
  "admin.sitedesign.pages_tab.add_a_page": "Add a page",
  "admin.sitedesign.pages_tab.legal_pages": "Legal pages",
  "admin.sitedesign.pages_tab.the_privacy_notice_terms_of":
    "The privacy notice, terms of use and accessibility statement each have a fixed address. While one is published, every public page links to it from the footer. Write their wording yourself, or start from Oculus's starter wording.",
  "admin.sitedesign.pages_tab.the_starter_wording_is_a":
    "The starter wording is a starting point, not legal advice. Fill in every word in [square brackets] (the page can't be published while one is left), take out what doesn't apply, and have your organization's own attorney check each page before you publish it.",
  "admin.sitedesign.pages_tab.the_starter_wording_describes_these":
    "The starter wording describes these only when the site uses them. This site uses:",
  "admin.sitedesign.pages_tab.nothing_was_ticked_from_the":
    "Nothing was ticked from the site's settings and pages: tick what the site uses.",
  "admin.sitedesign.pages_tab.a_new_page": "A new page",
  "admin.sitedesign.pages_tab.title": "Title",
  "admin.sitedesign.pages_tab.address": "Address",
  "admin.sitedesign.pages_tab.alone_makes_this_the_site":
    "/ alone makes this the site's home page. Otherwise it starts with /, then lower-case letters, digits and hyphens, such as /about or /visit/hours.",
  "admin.sitedesign.pages_tab.global_blocks": "Global blocks",
  "admin.sitedesign.pages_tab.a_global_block_is_edited":
    "A global block is edited once and shown on every page you place it on, such as your opening hours. Change it here and every page that shows it changes too.",
  "admin.sitedesign.pages_tab.this_site_has_no_global": "This site has no global blocks yet.",
  "admin.sitedesign.pages_tab.not_on_any_page": "Not on any page",
  "admin.sitedesign.pages_tab.this_global_block_needs_fixing":
    "This global block needs fixing: choose Edit.",
  "admin.sitedesign.pages_tab.add_a_global_block": "Add a global block",
  "admin.sitedesign.pages_tab.a_new_global_block": "A new global block",
  "admin.sitedesign.pages_tab.name": "Name",
  "admin.sitedesign.pages_tab.for_you_and_other_staff":
    "For you and other staff: it isn't shown on the public site.",
  "admin.sitedesign.pages_tab.pages_saved_in_the_draft":
    "Pages saved in the draft. Publish to show them.",
  "admin.sitedesign.pages_tab.save_pages": "Save pages",
  "admin.sitedesign.pages_tab.find_a_record_by_words": "Find a record by words",
  "admin.sitedesign.pages_tab.find": "Find",
  "admin.sitedesign.pages_tab.no_records_match": "No records match.",
  "admin.sitedesign.pages_tab.records_found": "Records found",
  "admin.sitedesign.pages_tab.chosen": "Chosen",
  "admin.sitedesign.pages_tab.popup": "Popup",
  "admin.sitedesign.pages_tab.show_one_of_your_global":
    "Show one of your global blocks in a box at the foot of this page, which visitors can close. Keep it short. Once a visitor closes it, a small cookie on your public site keeps it from coming back for a year (the box tells visitors so). To show it to everyone again, put the text in a new global block.",
  "admin.sitedesign.pages_tab.popup_title": "Popup title",
  "admin.sitedesign.pages_tab.shown_at_the_top_of":
    "Shown at the top of the box, such as Closed for the holidays.",
  "admin.sitedesign.pages_tab.size": "Size",
  "admin.sitedesign.pages_tab.heading": "Heading",
  "admin.sitedesign.pages_tab.text": "Text",
  "admin.sitedesign.pages_tab.plain_text_leave_a_blank":
    "Plain text. Leave a blank line between paragraphs.",
  "admin.sitedesign.pages_tab.the_site_image_s_id": "The site image's ID",
  "admin.sitedesign.pages_tab.the_digital_asset_s_record": "The digital asset's record ID",
  "admin.sitedesign.pages_tab.one_of_this_site_s": "One of this site's own images, by its ID.",
  "admin.sitedesign.pages_tab.its_first_image_shows_while":
    "Its first image shows while the asset is public on this site.",
  "admin.sitedesign.pages_tab.what_the_image_shows_in": "What the image shows, in words",
  "admin.sitedesign.pages_tab.caption_optional": "Caption (optional)",
  "admin.sitedesign.pages_tab.which_form": "Which form",
  "admin.sitedesign.pages_tab.introduction_optional": "Introduction (optional)",
  "admin.sitedesign.pages_tab.plain_text_shown_above_the": "Plain text shown above the form.",
  "admin.sitedesign.pages_tab.remove_link": "Remove link",
  "admin.sitedesign.pages_tab.add_a_link": "Add a link",
  "admin.sitedesign.pages_tab.search_box_label_optional": "Search box label (optional)",
  "admin.sitedesign.pages_tab.left_empty_search_the_collection":
    "Left empty: Search the collection.",
  "admin.sitedesign.pages_tab.heading_optional": "Heading (optional)",
  "admin.sitedesign.pages_tab.the_site_s_published_collections":
    "The site's published collections and fonds as cards, each with a picture, its description and a View link.",
  "admin.sitedesign.pages_tab.how_many_records": "How many records",
  "admin.sitedesign.pages_tab.the_site_s_browse_facets":
    "The site's browse facets, as links to searches.",
  "admin.sitedesign.pages_tab.the_collection_s_record_id": "The collection's record ID",
  "admin.sitedesign.pages_tab.the_fonds_record_id": "The fonds' record ID",
  "admin.sitedesign.pages_tab.its_published_parts_show_as":
    "Its published parts show as a grid while it is public on this site.",
  "admin.sitedesign.pages_tab.its_published_finding_aid_tree":
    "Its published finding-aid tree shows while it is public on this site.",
  "admin.sitedesign.pages_tab.how_many_items": "How many items",
  "admin.sitedesign.pages_tab.the_featured_record_s_id": "The featured record's ID",
  "admin.sitedesign.pages_tab.shown_with_its_image_and":
    "Shown with its image and title while it is public on this site.",
  "admin.sitedesign.pages_tab.left_empty_browse_by_decade": "Left empty: Browse by decade.",
  "admin.sitedesign.pages_tab.left_empty_latest_arrivals": "Left empty: Latest arrivals.",
  "admin.sitedesign.pages_tab.every_decade_the_site_s":
    "Every decade the site's public records cover, as links to searches.",
  "admin.sitedesign.pages_tab.each_place_shows_as_a":
    "Each place shows as a pin where it has a position, and in a list, while it is public on this site. Its position becomes public only here. The map's tiles come from the provider in System settings, which sees each visitor's address: say so in the site's privacy notice.",
  "admin.sitedesign.pages_tab.each_record_shows_by_its":
    "Each record shows by its first image while it is public on this site.",
  "admin.sitedesign.pages_tab.a_place_record_with_its":
    "A place record, with its latitude and longitude for a pin.",
  "admin.sitedesign.pages_tab.a_digital_asset_with_an":
    "A digital asset with an image, or any public record with one.",
  "admin.sitedesign.pages_tab.add_a_place": "Add a place",
  "admin.sitedesign.pages_tab.add_a_frame": "Add a frame",
  "admin.sitedesign.pages_tab.the_postcard_s_record_id": "The postcard's record ID",
  "admin.sitedesign.pages_tab.shown_with_its_image_its":
    "Shown with its image, its title and your message while it is public on this site.",
  "admin.sitedesign.pages_tab.message_optional": "Message (optional)",
  "admin.sitedesign.pages_tab.global_block": "Global block",
  "admin.sitedesign.pages_tab.shared_with_other_pages_edit":
    "Shared with other pages: edit it under Global blocks.",
  "admin.sitedesign.pages_tab.a_record_s_image": "A record's image",
  "admin.sitedesign.pages_tab.an_image_from_the_site_s": "An image from the site's media",
  "admin.sitedesign.pages_tab.list_of_links": "List of links",
  "admin.sitedesign.pages_tab.a_form": "A form",
  "admin.sitedesign.pages_tab.search_box": "Search box",
  "admin.sitedesign.pages_tab.browse_facets": "Browse facets",
  "admin.sitedesign.pages_tab.item_grid": "Item grid",
  "admin.sitedesign.pages_tab.finding_aid_tree": "Finding-aid tree",
  "admin.sitedesign.pages_tab.featured_item": "Featured item",
  "admin.sitedesign.pages_tab.recent_additions": "Recent additions",
  "admin.sitedesign.pages_tab.collections": "Collections",
  "admin.sitedesign.pages_tab.decade_bar": "Decade bar",
  "admin.sitedesign.pages_tab.film_strip": "Film strip",
  "admin.sitedesign.pages_tab.departure_board": "Departure board",
  "admin.sitedesign.pages_tab.postcard": "Postcard",
  "admin.sitedesign.pages_tab.map": "Map",
  "admin.sitedesign.pages_tab.contact_form": "Contact form",
  "admin.sitedesign.pages_tab.research_request": "Research request",
  "admin.sitedesign.pages_tab.donation_offer": "Donation offer",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email":
    "Asks for a name, an email address, an optional phone number and a message.",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email_2":
    "Asks for a name, an email address, what they are researching, what they would like to see, and records they already know of.",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email_3":
    "Asks for a name, an email address, what they would like to offer, and how they came to have it.",
  "admin.sitedesign.pages_tab.image": "Image",
  "admin.sitedesign.pages_tab.site_image": "Site image",
  "admin.sitedesign.pages_tab.links": "Links",
  "admin.sitedesign.pages_tab.form": "Form",
  "admin.sitedesign.pages_tab.block_value_type": "Block {value}: {type}",
  "admin.sitedesign.pages_tab.page_name": "Page: {name}",
  "admin.sitedesign.pages_tab.ticked_from_the_site_s_settings":
    "Ticked from the site's settings and pages: {picked}. Check the rest yourself, such as the online deed of gift form.",
  "admin.sitedesign.pages_tab.add_the_title_from_the_starter":
    "Add the {title} from the starter wording",
  "admin.sitedesign.pages_tab.add_the_title": "Add the {title}",
  "admin.sitedesign.pages_tab.the_page_what": 'The page "{what}"',
  "admin.sitedesign.pages_tab.global_block_name": "Global block: {name}",
  "admin.sitedesign.pages_tab.on_where": "On {where}",
  "admin.sitedesign.pages_tab.edit_name": "Edit {name}",
  "admin.sitedesign.pages_tab.remove_name": "Remove {name}",
  "admin.sitedesign.pages_tab.to_remove_it_take_it_off":
    "To remove it, take it off {count, plural, one {that page} other {those pages}} first.",
  "admin.sitedesign.pages_tab.a_global_block_holds_at_least":
    "A global block holds at least one block.",
  "admin.sitedesign.pages_tab.still_in_square_brackets_on_this":
    "Still in square brackets on this page ({left, number}), to fill in or remove before publishing",
  "admin.sitedesign.pages_tab.use_title": "Use {title}",
  "admin.sitedesign.pages_tab.no_popup": "No popup",
  "admin.sitedesign.pages_tab.a_global_block_that_is_gone": "A global block that is gone",
  "admin.sitedesign.pages_tab.section_heading": "Section heading",
  "admin.sitedesign.pages_tab.smaller_heading": "Smaller heading",
  "admin.sitedesign.pages_tab.kind_what_visitors_send_arrives_in":
    "{kind} What visitors send arrives in Public submissions.",
  "admin.sitedesign.pages_tab.link_value": "Link {value}",
  "admin.sitedesign.pages_tab.1_to_max_recent_items_number":
    "1 to {MAX_RECENT_ITEMS, number}: the site's most recently added or changed public records.",
  "admin.sitedesign.pages_tab.1_to_max_grid_items_number": "1 to {MAX_GRID_ITEMS, number}.",
  "admin.sitedesign.pages_tab.1_to_max_recent_items_number_2":
    "1 to {MAX_RECENT_ITEMS, number}: the newest public records, as a departure board.",
  "admin.sitedesign.pages_tab.place": "Place",
  "admin.sitedesign.pages_tab.frame": "Frame",
  "admin.sitedesign.pages_tab.item_value_record_id": "{item} {value}: record ID",
  "admin.sitedesign.pages_tab.remove_item_value": "Remove {item} {value}",
  "admin.sitedesign.redirects_tab.redirects_from_old_links": "Redirects from old links",
  "admin.sitedesign.redirects_tab.when_someone_follows_an_old":
    "When someone follows an old link to this site, such as one from your old Omeka S archive, and there is no page there any more, send them to the new address instead. A redirect works as soon as you save it: it isn't part of the design draft.",
  "admin.sitedesign.redirects_tab.add_a_redirect": "Add a redirect",
  "admin.sitedesign.redirects_tab.old_link": "Old link",
  "admin.sitedesign.redirects_tab.a_path_on_this_site":
    "A path on this site's address, such as /s/archive/item/123. You can paste the whole old address.",
  "admin.sitedesign.redirects_tab.new_address": "New address",
  "admin.sitedesign.redirects_tab.a_path_on_this_site_2":
    "A path on this site, such as /pages/about or /search?q=mill. Never another website.",
  "admin.sitedesign.redirects_tab.add_redirect": "Add redirect",
  "admin.sitedesign.redirects_tab.save_change": "Save change",
  "admin.sitedesign.redirects_tab.cancel": "Cancel",
  "admin.sitedesign.redirects_tab.old_links_to_it_will":
    'Old links to it will show "Page not found" again.',
  "admin.sitedesign.redirects_tab.loading": "Loading…",
  "admin.sitedesign.redirects_tab.no_redirects_yet": "No redirects yet.",
  "admin.sitedesign.redirects_tab.goes_to": "Goes to",
  "admin.sitedesign.redirects_tab.changed": "Changed",
  "admin.sitedesign.redirects_tab.actions": "Actions",
  "admin.sitedesign.redirects_tab.show_more_redirects": "Show more redirects",
  "admin.sitedesign.redirects_tab.saved_from_now_goes_to_to": "Saved: {from} now goes to {to}.",
  "admin.sitedesign.redirects_tab.changed_from_now_goes_to_to": "Changed: {from} now goes to {to}.",
  "admin.sitedesign.redirects_tab.removed_the_redirect_from_old":
    "Removed the redirect from {old}.",
  "admin.sitedesign.redirects_tab.change_where_changing_goes": "Change where {changing} goes",
  "admin.sitedesign.redirects_tab.remove_the_redirect_from_removing":
    "Remove the redirect from {removing}?",
  "admin.sitedesign.redirects_tab.remove_redirect": "Remove redirect",
  "admin.sitedesign.redirects_tab.total2_redirects_by_old_link":
    "{total, plural, one {# redirect} other {{total2} redirects}}, by old link",
  "admin.sitedesign.redirects_tab.change_from": "Change {from}",
  "admin.sitedesign.redirects_tab.remove_from": "Remove {from}",
  "admin.sitedesign.search_tab.loading": "Loading…",
  "admin.sitedesign.search_tab.search_and_sharing": "Search and sharing",
  "admin.sitedesign.search_tab.these_take_effect_as_soon":
    "These take effect as soon as you save them: they aren't part of the design draft.",
  "admin.sitedesign.search_tab.search_engines": "Search engines",
  "admin.sitedesign.search_tab.this_asks_search_engines_not":
    "This asks search engines not to list the site. It doesn't hide it: anyone with its address can still open it. To keep the site from the public, change its public access instead.",
  "admin.sitedesign.search_tab.description": "Description",
  "admin.sitedesign.search_tab.one_line_about_the_site":
    "One line about the site, shown when its pages are listed by a search engine or shared. Plain text; leave it empty for none.",
  "admin.sitedesign.search_tab.saved_the_public_site_uses":
    "Saved. The public site uses these now.",
  "admin.sitedesign.search_tab.save_search_and_sharing": "Save search and sharing",
  "admin.sitedesign.search_tab.let_search_engines_list_this_site":
    "Let search engines list this site",
  "admin.sitedesign.search_tab.ask_search_engines_not_to_list":
    "Ask search engines not to list this site",
  "admin.sitedesign.site_design.how_this_site_s_public":
    "How this site's public pages look: its menus, own pages, header and footer, theme, colours, fonts and logo. Your changes are kept as a draft: the public site shows them once you publish them.",
  "admin.sitedesign.site_design.only_this_site_s_managers":
    "Only this site's managers and system managers can change its design.",
  "admin.sitedesign.site_design.design": "Design",
  "admin.sitedesign.site_design.there_is_no_such_tab": "There is no such tab.",
  "admin.sitedesign.site_design.loading": "Loading…",
  "admin.sitedesign.site_design.throw_these_changes_away": "Throw these changes away?",
  "admin.sitedesign.site_design.throw_them_away": "Throw them away",
  "admin.sitedesign.site_design.keep_them": "Keep them",
  "admin.sitedesign.site_design.the_accessibility_check_found_things":
    "The accessibility check found things that may make the site harder to use. Check them before you publish:",
  "admin.sitedesign.site_design.go_back_and_fix_them": "Go back and fix them",
  "admin.sitedesign.site_design.publish_anyway": "Publish anyway",
  "admin.sitedesign.site_design.publish_changes": "Publish changes",
  "admin.sitedesign.site_design.discard_changes": "Discard changes",
  "admin.sitedesign.site_design.someone_else_changed_this_while":
    "Someone else changed this while you had it open, so your change wasn't saved. Load their version, then make your change again.",
  "admin.sitedesign.site_design.their_version_couldn_t_be":
    "Their version couldn't be loaded. Check your connection and try again.",
  "admin.sitedesign.site_design.load_their_version": "Load their version",
  "admin.sitedesign.site_design.this_site_s_own_colours":
    "This site's own colours and fonts were saved in a form this version of Oculus can't read, so the theme's are used. Your next save here replaces them.",
  "admin.sitedesign.site_design.no_themes_are_installed_yet":
    "No themes are installed yet. A system manager installs them in System settings.",
  "admin.sitedesign.site_design.themes": "Themes",
  "admin.sitedesign.site_design.a_theme_sets_the_colours":
    "A theme sets the colours, fonts and shapes of the public pages. Your site's own colours and fonts stay as they are when you change theme.",
  "admin.sitedesign.site_design.this_site_s_theme": "This site's theme",
  "admin.sitedesign.site_design.apply": "Apply",
  "admin.sitedesign.site_design.not_now": "Not now",
  "admin.sitedesign.site_design.apply_anyway": "Apply anyway",
  "admin.sitedesign.site_design.these_colours_are_too_low":
    "These colours are too low in contrast: text is hard to read for many people. Change them:",
  "admin.sitedesign.site_design.these_colours_pass_but_only":
    "These colours pass, but only just. Text may be hard to read for some people:",
  "admin.sitedesign.site_design.choose_a_theme_on_the":
    "Choose a theme on the Themes tab first. Then you can change its colours and fonts here.",
  "admin.sitedesign.site_design.colours_and_fonts_saved": "Colours and fonts saved.",
  "admin.sitedesign.site_design.colours_and_fonts": "Colours and fonts",
  "admin.sitedesign.site_design.leave_a_colour_empty_to":
    "Leave a colour empty to use the theme's. Colours are written as # and six digits or letters a to f, for example #1d4f73. Saving checks that text stays readable on its background.",
  "admin.sitedesign.site_design.the_theme_s_own_colours":
    "The theme's own colours and fonts couldn't be loaded, so they aren't shown beside the fields. You can still change and save the site's.",
  "admin.sitedesign.site_design.colours": "Colours",
  "admin.sitedesign.site_design.fonts": "Fonts",
  "admin.sitedesign.site_design.some_colours_are_too_low":
    "Some colours are too low in contrast to read, so nothing was saved. They are marked above.",
  "admin.sitedesign.site_design.save_colours_and_fonts": "Save colours and fonts",
  "admin.sitedesign.site_design.choose_a_theme_on_the_2":
    "Choose a theme on the Themes tab first. Then you can choose how each kind of page is laid out here.",
  "admin.sitedesign.site_design.page_templates": "Page templates",
  "admin.sitedesign.site_design.how_each_kind_of_public":
    'How each kind of public page is laid out. "The theme\'s" follows whatever the theme chooses, now and after it is updated.',
  "admin.sitedesign.site_design.the_page_not_found_restricted":
    "The page-not-found, restricted and password pages have one layout each.",
  "admin.sitedesign.site_design.layouts_saved_in_the_draft":
    "Layouts saved in the draft. Publish to show them.",
  "admin.sitedesign.site_design.save_layouts": "Save layouts",
  "admin.sitedesign.site_design.logo": "Logo",
  "admin.sitedesign.site_design.a_png_jpeg_or_webp":
    "A PNG, JPEG or WebP image shown in the header of the public pages, at most 2 MB and 4,000 pixels a side. Describe it in words for people who can't see it (for example, the organization's name as the logo spells it).",
  "admin.sitedesign.site_design.this_site_has_no_logo":
    "This site has no logo; its name shows instead.",
  "admin.sitedesign.site_design.the_logo_is_waiting_to":
    "The logo is waiting to be checked for viruses. Reload the page in a minute to see it.",
  "admin.sitedesign.site_design.the_logo_didn_t_pass":
    "The logo didn't pass the virus check, so it isn't shown on the site. Save another image.",
  "admin.sitedesign.site_design.the_site_s_logo": "The site's logo",
  "admin.sitedesign.site_design.change_description": "Change description",
  "admin.sitedesign.site_design.take_the_logo_off": "Take the logo off",
  "admin.sitedesign.site_design.the_logo_s_description": "The logo's description",
  "admin.sitedesign.site_design.save_description": "Save description",
  "admin.sitedesign.site_design.cancel": "Cancel",
  "admin.sitedesign.site_design.a_new_logo": "A new logo",
  "admin.sitedesign.site_design.logo_image": "Logo image",
  "admin.sitedesign.site_design.a_new_logo_image": "A new logo image",
  "admin.sitedesign.site_design.what_the_logo_shows_in": "What the logo shows, in words",
  "admin.sitedesign.site_design.save_logo": "Save logo",
  "admin.sitedesign.site_design.menus": "Menus",
  "admin.sitedesign.site_design.pages": "Pages",
  "admin.sitedesign.site_design.theme_settings": "Theme settings",
  "admin.sitedesign.site_design.headers_and_footers": "Headers and Footers",
  "admin.sitedesign.site_design.redirects": "Redirects",
  "admin.sitedesign.site_design.search_and_sharing": "Search and sharing",
  "admin.sitedesign.site_design.media": "Media",
  "admin.sitedesign.site_design.news": "News",
  "admin.sitedesign.site_design.events": "Events",
  "admin.sitedesign.site_design.design_what": "Design{what}",
  "admin.sitedesign.site_design.the_theme_colours_and_fonts": "the theme, colours and fonts",
  "admin.sitedesign.site_design.the_menus": "the menus",
  "admin.sitedesign.site_design.the_pages": "the pages",
  "admin.sitedesign.site_design.the_header_and_footer": "the header and footer",
  "admin.sitedesign.site_design.the_fields_shown": "the fields shown",
  "admin.sitedesign.site_design.published_the_public_site_shows_your":
    "Published. The public site shows your changes now.",
  "admin.sitedesign.site_design.your_changes_were_thrown_away_the":
    "Your changes were thrown away. The site looks as it did.",
  "admin.sitedesign.site_design.not_published_yet_parts_visitors_still":
    "Not published yet: {parts}. Visitors still see the site as it was.",
  "admin.sitedesign.site_design.their_version_is_loaded_make_your":
    "Their version is loaded. Make your change again.",
  "admin.sitedesign.site_design.the_theme_this_site_uses_unreadable":
    "The theme this site uses (“{unreadableTheme}”) is missing or can't be read now, so the public site can't be drawn with it. Apply another theme below; your other changes are kept.",
  "admin.sitedesign.site_design.version_version_what": "Version {version}{what}",
  "admin.sitedesign.site_design.apply_theme": "Apply {theme}",
  "admin.sitedesign.site_design.this_theme": "this theme",
  "admin.sitedesign.site_design.the_accessibility_check_found_things_that":
    "The accessibility check found things that may make the site harder to use with {chosen}:",
  "admin.sitedesign.site_design.the_public_site_now_uses_chosen":
    "The public site now uses {chosen}.",
  "admin.sitedesign.site_design.foreground_on_background_to_fixed_to":
    "{foreground} on {background}: {toFixed} to 1 (at least {minimum} to 1 needed)",
  "admin.sitedesign.site_design.too_little_contrast_on_label_of":
    "Too little contrast on {labelOf}: {value} to 1 (at least {value2} to 1 needed).",
  "admin.sitedesign.site_design.theme_role": "Theme: {role}",
  "admin.sitedesign.site_design.write_it_as_n_and_six":
    "Write it as # and six digits or letters a to f.",
  "admin.sitedesign.site_design.the_theme_s": "The theme's",
  "admin.sitedesign.site_design.the_theme_s_use": "The theme's ({use})",
  "admin.sitedesign.site_design.its_own": "its own",
  "admin.sitedesign.site_design.the_theme_s_themes": "The theme's ({themes})",
  "admin.sitedesign.site_design.the_image_is_larger_than_2":
    "The image is larger than 2 MB, the most a logo may be. Save a smaller copy and try again.",
  "admin.sitedesign.site_design.your_organization_has_used_all_its":
    "Your organization has used all its space for files.",
  "admin.sitedesign.site_design.the_server_is_running_out_of":
    "The server is running out of disk space. Ask whoever runs Oculus.",
  "admin.sitedesign.site_design.the_file_is_empty": "The file is empty.",
  "admin.sitedesign.site_design.this_server_isn_t_set_up":
    "This server isn't set up to keep files.",
  "admin.sitedesign.site_design.logo_saved": "Logo saved.",
  "admin.sitedesign.site_design.description_saved": "Description saved.",
  "admin.sitedesign.site_design.logo_taken_off_the_site_s":
    "Logo taken off. The site's name shows in its place.",
  "admin.sitedesign.site_design.take_the_logo_off_the_public":
    "Take the logo off the public site? The site's name will show in its place.",
  "admin.sitedesign.site_design.yes_take_it_off": "Yes, take it off",
  "admin.sitedesign.site_design.keep_the_logo": "Keep the logo",
  "admin.sitedesign.site_design.description_description": "Description: {description}",
  "admin.sitedesign.starter_themes.more_themes": "More themes",
  "admin.sitedesign.starter_themes.themes_that_come_with_oculus":
    "Themes that come with Oculus and aren't installed yet. Installing one lets every site choose it; nothing changes on a site until its managers choose it.",
  "admin.sitedesign.starter_themes.to_install_a_theme": "To install a theme",
  "admin.sitedesign.starter_themes.n_themes_are_installed_sites_can":
    "{n, plural, one {# theme is} other {# themes are}} installed. Sites can choose them now.",
  "admin.sitedesign.starter_themes.install_all_count_number_themes":
    "Install all {count, number} themes",
  "admin.sitedesign.starter_themes.starter_is_installed_sites_can_choose":
    "{starter} is installed. Sites can choose it now.",
  "admin.sitedesign.starter_themes.install_starter": "Install {starter}",
  "admin.sitedesign.types.page_background": "Page background",
  "admin.sitedesign.types.card_and_panel_background": "Card and panel background",
  "admin.sitedesign.types.body_text": "Body text",
  "admin.sitedesign.types.headings": "Headings",
  "admin.sitedesign.types.quiet_text_captions_dates": "Quiet text (captions, dates)",
  "admin.sitedesign.types.accent_buttons_current_page": "Accent (buttons, current page)",
  "admin.sitedesign.types.text_on_the_accent": "Text on the accent",
  "admin.sitedesign.types.highlight": "Highlight",
  "admin.sitedesign.types.links": "Links",
  "admin.sitedesign.types.borders": "Borders",
  "admin.sitedesign.types.search_box_and_field_borders": "Search box and field borders",
  "admin.sitedesign.types.search_box_and_field_background": "Search box and field background",
  "admin.sitedesign.types.header_background": "Header background",
  "admin.sitedesign.types.header_text_and_menu": "Header text and menu",
  "admin.sitedesign.types.site_name_in_the_header": "Site name in the header",
  "admin.sitedesign.types.footer_background": "Footer background",
  "admin.sitedesign.types.footer_text": "Footer text",
  "admin.sitedesign.types.image_placeholder_background": "Image placeholder background",
  "admin.sitedesign.types.image_placeholder_text": "Image placeholder text",
  "admin.sitedesign.types.the_reader_s_own_plain_font": "The reader's own plain font",
  "admin.sitedesign.types.the_reader_s_own_serif_font": "The reader's own serif font",
  "admin.sitedesign.types.the_reader_s_own_fixed_width": "The reader's own fixed-width font",
  "admin.sitedesign.types.headings_font": "Headings font",
  "admin.sitedesign.types.body_text_font": "Body text font",
  "admin.sitedesign.types.fixed_width_font_identifiers_codes":
    "Fixed-width font (identifiers, codes)",
  "admin.sitedesign.types.an_item_s_page": "An item's page",
  "admin.sitedesign.types.a_collection_s_page": "A collection's page",
  "admin.sitedesign.types.a_finding_aid": "A finding aid",
  "admin.sitedesign.types.search_and_browse_results": "Search and browse results",
  "admin.sitedesign.types.a_person_s_group_s_or": "A person's, group's or place's page",
  "admin.sitedesign.types.page_not_found": "Page not found",
  "admin.sitedesign.types.restricted_site": "Restricted site",
  "admin.sitedesign.types.site_password": "Site password",
  "admin.sitedesign.types.pictures_beside_the_details": "Pictures beside the details",
  "admin.sitedesign.types.pictures_above_the_details": "Pictures above the details",
  "admin.sitedesign.types.a_list": "A list",
  "admin.sitedesign.types.a_grid_of_pictures": "A grid of pictures",
  "admin.sitedesign.types.a_tree_you_can_open_and": "A tree you can open and close",
  "admin.sitedesign.types.a_plain_outline": "A plain outline",
  "admin.sitedesign.types.research_view_first_a_table_with":
    "Research view first (a table with filters)",
  "admin.sitedesign.types.standard": "Standard",
  "admin.sitedesign.types.privacy": "Privacy",
  "admin.sitedesign.types.privacy_notice": "Privacy notice",
  "admin.sitedesign.types.terms_of_use": "Terms of use",
  "admin.sitedesign.types.accessibility": "Accessibility",
  "admin.sitedesign.types.accessibility_statement": "Accessibility statement",
  "admin.sitedesign.legal_starters.feature_password":
    "A visitor password (the site's public access is Password)",
  "admin.sitedesign.legal_starters.feature_popups": "Popups that visitors close",
  "admin.sitedesign.legal_starters.feature_maps": "Maps",
  "admin.sitedesign.legal_starters.feature_deedform": "The online deed of gift form",
  "admin.sitedesign.legal_starters.feature_forms":
    "A contact, research request or donation offer form, or messages about an item (“Do you know more about this item?”, on every public item page)",
  "admin.sitesettings.rights_choices_section.rights_choices": "Rights choices",
  "admin.sitesettings.rights_choices_section.the_rights_statements_and_licenses":
    "The rights statements and licenses this site's editors can choose for a record. Untick the ones this site doesn't use. Records that already have one you hide keep it.",
  "admin.sitesettings.rights_choices_section.leave_at_least_one_ticked":
    "Leave at least one ticked, so editors have something to choose.",
  "admin.sitesettings.rights_choices_section.saved_editors_see_the_new":
    "Saved. Editors see the new list at once.",
  "admin.sitesettings.rights_choices_section.save_rights_choices": "Save rights choices",
  "admin.sitesettings.rights_choices_section.creative_commons": "Creative Commons",
  "admin.sitesettings.languages.title": "Languages",
  "admin.sitesettings.languages.help":
    "The languages the public site offers its visitors. Visitors see the one they choose with the site's language links, else their browser's, else the default. Records are shown as they were catalogued, never machine-translated.",
  "admin.sitesettings.languages.offered": "Offered languages",
  "admin.sitesettings.languages.awaiting_review":
    "Its words still wait for a fluent speaker's review, so visitors aren't offered it yet.",
  "admin.sitesettings.languages.default": "Default language",
  "admin.sitesettings.languages.tick_one": "Tick at least one language.",
  "admin.sitesettings.languages.save": "Save languages",
  "audit.site_languages": "Changed the languages of {site}: {offered}, {language} by default",
  "admin.sitesettings.site_settings.settings_for_this_site_alone":
    "Settings for this site alone. Changing them asks for your password again if you signed in a while ago.",
  "admin.sitesettings.site_settings.only_this_site_s_managers":
    "Only this site's managers and system managers can change its settings.",
  "admin.sitesettings.site_settings.loading": "Loading…",
  "admin.sitesettings.site_settings.footer": "Footer",
  "admin.sitesettings.site_settings.saved_visitors_see_the_change":
    "Saved. Visitors see the change at once.",
  "admin.sitesettings.site_settings.save_footer": "Save footer",
  "admin.sitesettings.site_settings.who_can_see_the_public": "Who can see the public site",
  "admin.sitesettings.site_settings.public_access": "Public access",
  "admin.sitesettings.site_settings.this_site_has_no_password":
    "This site has no password yet, so visitors will find it closed. A system manager sets the password in System settings, Sites.",
  "admin.sitesettings.site_settings.save": "Save",
  "admin.sitesettings.site_settings.open": "Open",
  "admin.sitesettings.site_settings.anyone_can_see_the_site_s":
    "Anyone can see the site's public pages.",
  "admin.sitesettings.site_settings.password": "Password",
  "admin.sitesettings.site_settings.visitors_enter_the_site_s_password":
    "Visitors enter the site's password first. Give it only to the people who should see the site.",
  "admin.sitesettings.site_settings.restricted": "Restricted",
  "admin.sitesettings.site_settings.closed_to_the_public_every_page":
    "Closed to the public. Every page says the site is restricted and nothing else.",
  "admin.sitesettings.site_settings.site_settings_what": "Site settings{what}",
  "admin.sitesettings.site_settings.a_small_line_at_the_end":
    "A small line at the end of every public page's footer, linking to the Oculus project on GitHub. Visitors' browsers fetch nothing from GitHub unless they follow the link.",
  "admin.sitesettings.site_settings.show_powered_by_oculus_in_the":
    "Show ‘Powered by Oculus’ in the footer",
  "admin.sitesettings.site_settings.for_changes_to_who_may_see":
    "For changes to who may see this site",
  "admin.storage.boxes.back_to_storage": "Back to storage",
  "admin.storage.boxes.all_containers": "All containers",
  "admin.storage.boxes.change_many_boxes_at_once":
    "Change many boxes at once, merge one box into another, or download the list.",
  "admin.storage.boxes.loading": "Loading…",
  "admin.storage.boxes.no_containers_yet_add_them":
    "No containers yet. Add them on the Storage screen.",
  "admin.storage.boxes.download_the_list_csv": "Download the list (CSV)",
  "admin.storage.boxes.pick": "Pick",
  "admin.storage.boxes.container": "Container",
  "admin.storage.boxes.type": "Type",
  "admin.storage.boxes.indicator": "Indicator",
  "admin.storage.boxes.barcode": "Barcode",
  "admin.storage.boxes.profile": "Profile",
  "admin.storage.boxes.what_to_change": "What to change",
  "admin.storage.boxes.container_profile": "Container profile",
  "admin.storage.boxes.move_them_to": "Move them to",
  "admin.storage.boxes.everything_in_them_moves_with": "Everything in them moves with them.",
  "admin.storage.boxes.container_type": "Container type",
  "admin.storage.boxes.change_them": "Change them",
  "admin.storage.boxes.each_one_s_name_where":
    "Each one's name, where it is, its container profile and its barcode.",
  "admin.storage.boxes.merge_one_container_into_another": "Merge one container into another",
  "admin.storage.boxes.empty_this_one": "Empty this one",
  "admin.storage.boxes.into_this_one": "Into this one",
  "admin.storage.boxes.day_of_the_merge": "Day of the merge",
  "admin.storage.boxes.yyyy_mm_dd_its_records":
    "YYYY-MM-DD. Its records keep their folders; the emptied box stays, so their history stays complete.",
  "admin.storage.boxes.merge": "Merge",
  "admin.storage.boxes.pick_the_containers_to_change_first": "Pick the containers to change first.",
  "admin.storage.boxes.choose_where_they_go": "Choose where they go.",
  "admin.storage.boxes.changed_n_containers":
    "Changed {changes, plural, one {# container} other {# containers}}.",
  "admin.storage.boxes.choose_both_containers_and_the_day":
    "Choose both containers and the day of the merge (YYYY-MM-DD).",
  "admin.storage.boxes.moved_n_records_and_n_folders":
    "Moved {moved, plural, one {# record} other {# records}} and {rehoused, plural, one {# folder} other {# folders}}.",
  "admin.storage.boxes.pick_path": "Pick {path}",
  "admin.storage.boxes.change_the_n_picked_containers":
    "Change the {picked, plural, one {# picked container} other {# picked containers}}",
  "admin.storage.boxes.their_container_profile": "Their container profile",
  "admin.storage.boxes.where_they_are": "Where they are",
  "admin.storage.boxes.their_container_type": "Their container type",
  "admin.storage.boxes.none": "None",
  "admin.storage.boxes.print_labels_for_the_n_picked":
    "Print labels for the {picked, plural, one {# picked container} other {# picked containers}}",
  "admin.storage.boxes.container_labels": "container labels",
  "admin.storage.container.find_a_container": "Find a container",
  "admin.storage.container.find_a_container_by_barcode": "Find a container by barcode",
  "admin.storage.container.scan_the_label_or_type":
    "Scan the label, or type the code and press Enter.",
  "admin.storage.container.find": "Find",
  "admin.storage.container.back_to_storage": "Back to storage",
  "admin.storage.container.there_is_no_such_place": "There is no such place.",
  "admin.storage.container.loading": "Loading…",
  "admin.storage.container.inside_it": "Inside it",
  "admin.storage.container.records_in_it": "Records in it",
  "admin.storage.container.show": "Show",
  "admin.storage.container.no_records_you_can_see": "No records you can see are here.",
  "admin.storage.container.record": "Record",
  "admin.storage.container.folder_or_position": "Folder or position",
  "admin.storage.container.where": "Where",
  "admin.storage.container.print_a_label_for_this": "Print a label for this place",
  "admin.storage.container.its_name_where_it_is":
    "Its name, where it is, its container profile and its barcode.",
  "admin.storage.container.print_labels_for_the_records":
    "Print labels for the records listed above",
  "admin.storage.container.each_record_s_id_number":
    "Each record's ID number (also as a barcode), its title and where it belongs.",
  "admin.storage.container.no_container_has_the_barcode_code":
    "No container has the barcode {code}.",
  "admin.storage.container.container_type": "Container type",
  "admin.storage.container.indicator": "Indicator",
  "admin.storage.container.barcode": "Barcode",
  "admin.storage.container.container_profile": "Container profile",
  "admin.storage.container.environment": "Environment",
  "admin.storage.container.security": "Security",
  "admin.storage.container.staff_note": "Staff note",
  "admin.storage.container.only_what_sits_directly_in_it": "Only what sits directly in it",
  "admin.storage.container.also_what_is_in_the_places": "Also what is in the places inside it",
  "admin.storage.container.records_in_location": "Records in {location}",
  "admin.storage.container.a_record": "A record",
  "admin.storage.container.label_location": "label {location}",
  "admin.storage.container.labels_location": "labels {location}",
  "admin.storage.labels.label_stock": "Label stock",
  "admin.storage.labels.start_at_label": "Start at label",
  "admin.storage.labels.avery_5160_30_a_sheet_1": 'Avery 5160: 30 a sheet, 1" x 2⅝"',
  "admin.storage.labels.avery_5163_10_a_sheet_2": 'Avery 5163: 10 a sheet, 2" x 4"',
  "admin.storage.labels.avery_5164_6_a_sheet_3": 'Avery 5164: 6 a sheet, 3⅓" x 4"',
  "admin.storage.labels.start_at_a_label_from_1": "Start at a label from 1 to {perSheet}.",
  "admin.storage.labels.choose_something_to_label_first": "Choose something to label first.",
  "admin.storage.labels.at_most_max_labels_labels_at":
    "At most {MAX_LABELS} labels at once. Choose fewer.",
  "admin.storage.labels.1_is_the_top_left_counting":
    "1 is the top left, counting across then down (1 to {perSheet}), so a part-used sheet can be finished.",
  "admin.storage.labels.download_n_labels_pdf":
    "{count, plural, one {Download the label (PDF)} other {Download # labels (PDF)}}",
  "admin.storage.shelf_report.back_to_storage": "Back to storage",
  "admin.storage.shelf_report.shelf_report": "Shelf report",
  "admin.storage.shelf_report.the_boxes_and_other_containers":
    "The boxes and other containers on each shelf, and the space their profiles take (inside measurements). Folders inside a box count with the box.",
  "admin.storage.shelf_report.loading": "Loading…",
  "admin.storage.shelf_report.no_containers_are_on_any": "No containers are on any shelf yet.",
  "admin.storage.shelf_report.containers_on_each_shelf": "Containers on each shelf",
  "admin.storage.shelf_report.shelf_or_place": "Shelf or place",
  "admin.storage.shelf_report.containers": "Containers",
  "admin.storage.shelf_report.without_a_profile": "Without a profile",
  "admin.storage.shelf_report.space_taken_cubic_feet": "Space taken (cubic feet)",
  "admin.storage.shelf_report.or_more": " or more",
  "admin.storage.storage.storage": "Storage",
  "admin.storage.storage.rooms_shelves_and_the_boxes":
    "Rooms, shelves and the boxes and folders on them. Moving a box moves everything in it. Only staff see this.",
  "admin.storage.storage.loading": "Loading…",
  "admin.storage.storage.locations": "Locations",
  "admin.storage.storage.no_rooms_or_shelves_yet": "No rooms or shelves yet.",
  "admin.storage.storage.add_a_room_or_outside": "Add a room or outside place",
  "admin.storage.storage.kind": "Kind",
  "admin.storage.storage.name": "Name",
  "admin.storage.storage.level": "Level",
  "admin.storage.storage.can_it_be_moved_as": "Can it be moved as one (a box, a folder, a drawer)?",
  "admin.storage.storage.container_type": "Container type",
  "admin.storage.storage.indicator": "Indicator",
  "admin.storage.storage.the_number_or_letter_on":
    "The number or letter on it, such as 12 for Box 12.",
  "admin.storage.storage.barcode": "Barcode",
  "admin.storage.storage.letters_and_digits_with_or":
    "Letters and digits, with . _ or - between them. No two containers share one.",
  "admin.storage.storage.container_profile": "Container profile",
  "admin.storage.storage.staff_note": "Staff note",
  "admin.storage.storage.environment": "Environment",
  "admin.storage.storage.environment_help":
    "Temperature, damp, light, and how it is watched. What is inside it shares it.",
  "admin.storage.storage.security": "Security",
  "admin.storage.storage.security_help": "Locks, alarms and who holds the key. Staff only.",
  "admin.storage.storage.save": "Save",
  "admin.storage.storage.cancel": "Cancel",
  "admin.storage.storage.container_profiles": "Container profiles",
  "admin.storage.storage.no_container_profiles_yet": "No container profiles yet.",
  "admin.storage.storage.inside_size_width_x_height": "Inside size (width x height x depth)",
  "admin.storage.storage.change": "Change",
  "admin.storage.storage.add_a_container_profile": "Add a container profile",
  "admin.storage.storage.a_new_container_profile": "A new container profile",
  "admin.storage.storage.for_example_hollinger_15_x": "For example Hollinger 15 x 10 x 5.",
  "admin.storage.storage.inside_width": "Inside width",
  "admin.storage.storage.inside_height": "Inside height",
  "admin.storage.storage.inside_depth": "Inside depth",
  "admin.storage.storage.measured_in": "Measured in",
  "admin.storage.storage.you_may_not_change_storage": "You may not change storage.",
  "admin.storage.storage.someone_else_saved_this_since_you":
    "Someone else saved this since you opened it. Reload and try again.",
  "admin.storage.storage.on_display": "On display",
  "admin.storage.storage.outside_the_organization": "Outside the organization",
  "admin.storage.storage.barcode_barcode": "barcode {barcode}",
  "admin.storage.storage.add_inside": "Add inside",
  "admin.storage.storage.change_existing": "Change {existing}",
  "admin.storage.storage.a_new_room_or_outside_place": "A new room or outside place",
  "admin.storage.storage.a_new_place_inside_parent": "A new place inside {parent}",
  "admin.storage.storage.no_it_stays_put": "No, it stays put",
  "admin.storage.storage.yes_it_is_a_container": "Yes, it is a container",
  "admin.storage.storage.for_example_container_types": "For example {CONTAINER_TYPES}.",
  "admin.storage.storage.none": "None",
  "admin.storage.storage.sizes_of_box_you_use_measured":
    "Sizes of box you use, measured inside. The shelf report and “calculate extent” use them.",
  "admin.storage.storage.give_the_width_height_and_depth":
    "Give the width, height and depth as numbers.",
  "admin.storage.storage.change_name": "Change {name}",
  "admin.storage.storage.inches": "Inches",
  "admin.storage.storage.centimetres": "Centimetres",
  "admin.storage.storage_nav.storage": "Storage",
  "admin.storage.storage_nav.rooms_shelves_and_boxes": "Rooms, shelves and boxes",
  "admin.storage.storage_nav.shelf_report": "Shelf report",
  "admin.storage.storage_nav.all_containers": "All containers",
  "admin.storage.storage_panel.place_in_boxes_from_the":
    "Place in boxes from the storage-location text",
  "admin.storage.storage_panel.on_which_shelf_or_place": "On which shelf or place",
  "admin.storage.storage_panel.day_they_were_placed": "Day they were placed",
  "admin.storage.storage_panel.yyyy_mm_dd": "YYYY-MM-DD",
  "admin.storage.storage_panel.check": "Check",
  "admin.storage.storage_panel.do_it": "Do it",
  "admin.storage.storage_panel.new_containers": "New containers",
  "admin.storage.storage_panel.left_for_you_to_place": "Left for you to place:",
  "admin.storage.storage_panel.not_placed": "Not placed",
  "admin.storage.storage_panel.a_record": "A record",
  "admin.storage.storage_panel.storage": "Storage",
  "admin.storage.storage_panel.no_location_recorded_yet": "No location recorded yet.",
  "admin.storage.storage_panel.authorised_by": ", move authorised by {name}",
  "admin.storage.storage_panel.away_from_its_usual_place": " (away from its usual place)",
  "admin.storage.storage_panel.calculate_extent": "Calculate extent",
  "admin.storage.storage_panel.none_of_this_or_what":
    "None of this or what is filed under it is in a container yet.",
  "admin.storage.storage_panel.the_text_isn_t_a_list":
    'the text isn\'t a list like "Box 1; Folder 2"',
  "admin.storage.storage_panel.two_containers_there_match": "two containers there match",
  "admin.storage.storage_panel.it_already_has_a_location": "it already has a location",
  "admin.storage.storage_panel.there_are_no_more_storage_levels":
    "there are no more storage levels below",
  "admin.storage.storage_panel.a_place_there_already_has_that":
    "a place there already has that name",
  "admin.storage.storage_panel.too_many_new_containers_at_once": "too many new containers at once",
  "admin.storage.storage_panel.for_this_record_and_everything_filed":
    "For this record and everything filed under it: text like “Box 1; Folder 2” in the storage location becomes containers on the place you choose. Records that already have a location are left alone.",
  "admin.storage.storage_panel.link_what_since_since_what2": "{link}{what} since {since}{what2}",
  "admin.storage.storage_panel.not_in_containers_of_the_records":
    "{notInContainers} of the records aren't in a container.",
  "admin.storage.storage_panel.draft_extent_name_copy_it_into":
    "Draft extent: {name}. Copy it into the extent field if it is right.{what}",
  "admin.storage.storage_panel.made_and_placed":
    "Done: made {made, plural, one {# container} other {# containers}} and placed {placed, plural, one {# record} other {# records}}.",
  "admin.storage.storage_panel.would_make_and_place":
    "It would make {made, plural, one {# container} other {# containers}} and place {placed, plural, one {# record} other {# records}}.",
  "admin.storage.queries.you_can_t_see_storage_you":
    "You can't see storage: you need to view records on a site.",
  "admin.storage.queries.box": "Box",
  "admin.storage.queries.folder": "Folder",
  "admin.storage.queries.oversize_folder": "Oversize folder",
  "admin.storage.queries.map_drawer": "Map drawer",
  "admin.storage.queries.shelf": "Shelf",
  "admin.storage.box_list.container": "Container",
  "admin.storage.box_list.where": "Where",
  "admin.storage.box_list.type": "Type",
  "admin.storage.box_list.indicator": "Indicator",
  "admin.storage.box_list.barcode": "Barcode",
  "admin.storage.box_list.profile": "Profile",
  "admin.submissions.submissions.what_visitors_sent_through_the":
    "What visitors sent through the forms on this site's pages. Their names, addresses and messages are personal: they are shown only here, to the site's managers.",
  "admin.submissions.submissions.only_this_site_s_managers":
    "Only this site's managers and system managers can read its submissions.",
  "admin.submissions.submissions.which_submissions": "Which submissions",
  "admin.submissions.submissions.loading": "Loading…",
  "admin.submissions.submissions.nothing_new_submissions_arrive_here":
    "Nothing new. Submissions arrive here when visitors send a form.",
  "admin.submissions.submissions.none_here": "None here.",
  "admin.submissions.submissions.this_submission_can_t_be":
    "This submission can't be shown: what was stored no longer passes the check.",
  "admin.submissions.submissions.name": "Name",
  "admin.submissions.submissions.email": "Email",
  "admin.submissions.submissions.phone": "Phone",
  "admin.submissions.submissions.mark_as_read": "Mark as read",
  "admin.submissions.submissions.archive": "Archive",
  "admin.submissions.submissions.mark_as_new": "Mark as new",
  "admin.submissions.submissions.contact_form": "Contact form",
  "admin.submissions.submissions.research_request": "Research request",
  "admin.submissions.submissions.donation_offer": "Donation offer",
  "admin.submissions.submissions.message": "Message",
  "admin.submissions.submissions.what_they_are_researching": "What they are researching",
  "admin.submissions.submissions.what_they_would_like_to_know":
    "What they would like to know or see",
  "admin.submissions.submissions.records_or_collections_they_already_know":
    "Records or collections they already know of",
  "admin.submissions.submissions.what_they_would_like_to_offer": "What they would like to offer",
  "admin.submissions.submissions.how_they_came_to_have_them": "How they came to have them",
  "admin.submissions.submissions.new": "New",
  "admin.submissions.submissions.read": "Read",
  "admin.submissions.submissions.archived": "Archived",
  "admin.submissions.submissions.all": "All",
  "admin.submissions.submissions.public_submissions_what": "Public submissions{what}",
  "admin.submissions.submissions.marked_as_new": "Marked as new.",
  "admin.submissions.submissions.marked_as_read": "Marked as read.",
  "admin.submissions.submissions.archived_2": "Archived.",
  "admin.submissions.submissions.form": "Form",
  "admin.submissions.submissions.a_visitor": "a visitor",
  "admin.submissions.submissions.kind_from_answers_status": "{kind} from {answers}: {status}",
  "admin.submissions.submissions.received_received_at": "Received {receivedAt}",
  "admin.wizard.add_person.surname_or_the_one_name": "Surname, or the one name they went by",
  "admin.wizard.add_person.name": "Name",
  "admin.wizard.add_person.forenames": "Forenames",
  "admin.wizard.add_person.title_or_epithet_if_any": "Title or epithet, if any",
  "admin.wizard.add_person.jr_captain_dr": "Jr., Captain, Dr.",
  "admin.wizard.add_person.subordinate_units_if_any": "Subordinate units, if any",
  "admin.wizard.add_person.one_per_line_from_the": "One per line, from the highest down.",
  "admin.wizard.add_person.place_if_it_tells_them": "Place, if it tells them apart",
  "admin.wizard.add_person.dates_in_the_name_if": "Dates in the name, if any",
  "admin.wizard.add_person.leave_out_a_living_person":
    "Leave out a living person's birth date: the name is public once published.",
  "admin.wizard.add_person.type_the_name_to_see": "Type the name to see how it will read.",
  "admin.wizard.add_person.loading": "Loading…",
  "admin.wizard.add_person.add_a_person": "Add a person",
  "admin.wizard.add_person.your_role_on_this_site":
    "Your role on this site doesn't include making records.",
  "admin.wizard.add_person.a_person_family_or_organization":
    "A person, family or organization that records can name: as a creator, a donor, a sitter in a photograph. One question at a time; you can stop and pick it up later.",
  "admin.wizard.add_person.who_is_it": "Who is it?",
  "admin.wizard.add_person.a_person": "A person",
  "admin.wizard.add_person.a_family": "A family",
  "admin.wizard.add_person.an_organization_a_business_a_church":
    "An organization (a business, a church, a club, a school)",
  "admin.wizard.add_person.is_this_a_person_a_family":
    "Is this a person, a family or an organization?",
  "admin.wizard.add_person.it_decides_how_the_name_is":
    "It decides how the name is written and which details are asked for.",
  "admin.wizard.add_person.what_is_the_name": "What is the name?",
  "admin.wizard.add_person.the_name_is_written_in_the":
    "The name is written in the order the Library of Congress uses, so it sorts and matches with other collections. It is public once the record is published.",
  "admin.wizard.add_person.reads_name": "Reads: {name}",
  "admin.wizard.add_person.there_is_no_template_for_people":
    "There is no template for people, families and organizations yet. A system manager can add one from the standard “Person, family or organization” preset under Settings, Templates.",
  "admin.wizard.add_person.wizards": "Wizards",
  "admin.wizard.add_person.a_new_person": "A new person",
  "admin.wizard.add_person.save_and_add_another": "Save and add another",
  "admin.wizard.unfinished_wizards.wizards": "Wizards",
  "admin.wizard.unfinished_wizards.unfinished_wizards": "Unfinished wizards",
  "admin.wizard.unfinished_wizards.loading": "Loading…",
  "admin.wizard.unfinished_wizards.none_wizards_you_stop_before":
    "None. Wizards you stop before saving are kept here.",
  "admin.wizard.unfinished_wizards.delete": "Delete",
  "admin.wizard.unfinished_wizards.item_records": "Item records",
  "admin.wizard.unfinished_wizards.label_a_wizard_no_longer_offered":
    "{label} (a wizard no longer offered)",
  "admin.wizard.unfinished_wizards.saved_updated_at": "saved {updatedAt}",
  "admin.wizard.unfinished_wizards.delete_the_unfinished_wizard_label":
    "Delete the unfinished wizard {label}",
  "admin.wizard.wizard.unfinished_wizards": "Unfinished wizards",
  "admin.wizard.wizard.loading": "Loading…",
  "admin.wizard.wizard.open_it": "Open it",
  "admin.wizard.wizard.start_another": "Start another",
  "admin.wizard.wizard.use_the_full_form_instead": "Use the full form",
  "admin.wizard.wizard.required": " (required)",
  "admin.wizard.wizard.back": "Back",
  "admin.wizard.wizard.not_sure": "Not sure",
  "admin.wizard.wizard.back_to_the_review": "Back to the review",
  "admin.wizard.wizard.next": "Next",
  "admin.wizard.wizard.check_your_answers": "Check your answers",
  "admin.wizard.wizard.nothing_is_saved_as_a":
    "Nothing is saved as a record until you choose Save. Edit any answer first.",
  "admin.wizard.wizard.not_answered": "Not answered",
  "admin.wizard.wizard.edit": "Edit",
  "admin.wizard.wizard.checking_for_possible_duplicates": "Checking for possible duplicates…",
  "admin.wizard.wizard.a_record_with_a_similar": "A record with a similar name is already here:",
  "admin.wizard.wizard.records_with_similar_names_are":
    "Records with similar names are already here:",
  "admin.wizard.wizard.save_as_a_draft_record": "Save as a draft record",
  "admin.wizard.wizard.that_unfinished_wizard_belongs_to_another":
    "That unfinished wizard belongs to another wizard.",
  "admin.wizard.wizard.this_unfinished_wizard_couldn_t_be":
    "This unfinished wizard couldn't be opened. {loadProblem}",
  "admin.wizard.wizard.a_draft_record": "a draft record",
  "admin.wizard.wizard.as_made_what": "as {madeWhat}",
  "admin.wizard.wizard.saved_title_what": "Saved {title}{what}.",
  "admin.wizard.wizard.title_done": "{title}: done",
  "admin.wizard.wizard.step_number_of_total_number": "Step {number} of {total, number}",
  "admin.wizard.wizard.standard_asks_for_this": "{standard} asks for this.",
  "admin.wizard.wizard.you_answered_not_sure_type_an":
    "You answered “not sure”. Type an answer and choose Next to change that.",
  "admin.wizard.wizard.your_answers_couldn_t_be_saved":
    "Your answers couldn't be saved for later just now: they are still here. {keepProblem}",
  "admin.wizard.wizard.edit_name_of": "Edit: {nameOf}",
  "admin.wizard.wizard.still_needed_before_saving_needed_answer":
    "Still needed before saving: {needed}. Answer {count, plural, one {it} other {them}} with Edit, or keep this wizard for later.",
  "admin.wizard.wizard.i_checked_this_is_not_the":
    "I checked: this is not the same as any of these",
  // Words added on main while T-139a2's catalog move waited (merged by train-M3-9).
  // A file's preservation history (T-144b3, D-545): the file's panel.
  "preservation.history.open": "History of {name}",
  "preservation.history.title": "Preservation history of {name}",
  "preservation.history.lead":
    "What Oculus has done with this file since it was stored: its format, the virus scans, and each time its stored copy was read again and compared with the checksum made at upload. Each check that found a problem is kept; of the checks that found it unchanged, only the last.",
  "preservation.history.premis": "Download as PREMIS XML",
  "preservation.history.close": "Close the history",
  "preservation.history.unreadable": "The history couldn't be read: {problem}",
  "preservation.history.format_none": "Format: not identified yet.",
  "preservation.history.format":
    "Format: {name} (PRONOM ID {puid}; {risk, select, preferred {preferred} acceptable {acceptable} at_risk {at risk} other {not identified}}), identified {when, date, medium}.",
  "preservation.history.fixity_none":
    "Its stored copy hasn't been read again since its upload yet.",
  "preservation.history.fixity_ok":
    "Its stored copy was last read again and found unchanged {when, date, medium}.",
  "preservation.history.fixity_failed":
    "Its last check, {when, date, medium}, found that {failure, select, mismatch {its stored copy has changed} missing {its stored copy is missing} other {its stored copy couldn't be read}}.",
  "preservation.history.checksum": "SHA-256 checksum:",
  // The second storage location (T-144b7, D-549).
  "preservation.history.second_ok":
    "Its copy in the second storage location was last checked or made, and found unchanged, {when, date, medium}.",
  "preservation.history.second_failed":
    "{failure, select, missing {Its copy in the second storage location was found missing {when, date, medium}; the background job copies it there again while the files folder's copy isn't failing.} mismatch {Its copy in the second storage location had changed when checked {when, date, medium}.} other {Its copy in the second storage location couldn't be read when checked {when, date, medium}.}}",
  "preservation.fixity.second_title": "Second storage location",
  "preservation.fixity.second_not_set":
    "No second storage location is set, so each stored file has one copy, on this server: one failed disk could lose them all. Ask whoever runs the server to set OCULUS_SECOND_COPY_DIR to an empty folder on another disk, a network share or a storage bucket mounted as a folder, or OCULUS_SECOND_COPY_BUCKET to an S3-compatible bucket where nothing can be mounted. Oculus then copies every stored file there and checks those copies on the same cycle.",
  "preservation.fixity.second_problem":
    "A second storage location is set but can't be used, so no second copies are being made: {problem, select, folder_missing {its folder doesn't exist (if it is on another disk or a share, it may not be mounted).} folder_lost {it has lost Oculus's mark although copies are recorded there (its disk may not be mounted).} folder_not_ours {it holds other files; Oculus only fills an empty folder.} folder_shared {it is marked as another Oculus install's.} folder_same_disk {it is an empty folder on the files folder's own disk, often a disk that isn't mounted.} folder_stalled {it didn't answer in time (a network share or disk may have stopped responding).} bucket_refused {its bucket refused the access key.} bucket_missing {its bucket doesn't exist at that address.} bucket_unreachable {its bucket couldn't be reached.} bucket_stalled {its bucket didn't answer in time.} bucket_lost {its bucket has lost Oculus's mark although copies are recorded there.} bucket_not_ours {its bucket holds other files; Oculus only fills an empty one.} bucket_shared {its bucket is marked as another Oculus install's.} bucket_both_set {both a folder and a bucket are set; set only one.} bucket_bad_region {its bucket's region is wrong.} other {its folder or bucket isn't one Oculus may use.}} System settings › Health says how to fix it.",
  "preservation.fixity.second_same_disk":
    "The second storage location is on the same disk as the files folder: its copies guard against a changed file, not a failed disk.",
  "preservation.fixity.second_ready":
    "The background job copies each stored file to the second storage location and checks those copies on the same cycle. The counts below say how far it has got.",
  "preservation.fixity.second_copied":
    "{count, plural, one {# file copied there and found unchanged.} other {# files copied there and found unchanged.}}",
  "preservation.fixity.second_waiting":
    "{count, plural, one {# file waiting to be copied.} other {# files waiting to be copied.}}",
  "preservation.fixity.second_failing":
    "{count, plural, one {# file whose second copy failed its last check.} other {# files whose second copy failed their last check.}}",
  "preservation.fixity.where":
    "{location, select, second {Second location:} other {Files folder:}}",
  "preservation.fixity.other_copy":
    "{other, select, ok {The other copy was last found unchanged {ok, date, medium}.} mismatch {The other copy has changed too.} missing {The other copy is missing too.} unreadable {The other copy couldn't be read either.} other {No other copy is known.}}",
  "preservation.fixity.repair_second":
    "When the other copy was last found unchanged, choose Put back from the other copy: Oculus reads that copy again first and writes it over the damaged one only if it is still unchanged. Oculus never does this by itself; a second copy found missing is copied there again by the background job. A file over 1 GB is put back by hand (the second location keeps the files folder's layout).",
  "preservation.fixity.new": "New:",
  "preservation.fixity.unseen":
    "{count, plural, one {# file failed its check and nobody has looked yet.} other {# files failed their check and nobody has looked yet.}} A message stays at the top of every screen until someone has.",
  "preservation.fixity.emailed": "System managers are emailed once about each.",
  "preservation.fixity.no_email":
    "Email isn't set up on this server, so nobody was emailed. Whoever runs the server can turn it on.",
  "preservation.fixity.seen_button": "I've looked at these",
  "preservation.fixity.seen_done": "Thank you. The files stay listed here until they check right.",
  "preservation.fixity.repair_button": "Put back from the other copy",
  "preservation.fixity.repair_confirm_title": "Put this copy back from the other one?",
  "preservation.fixity.repair_confirm":
    "{location, select, second {The second location's copy of {name} will be replaced by the files folder's copy.} other {The files folder's copy of {name} will be replaced by the second location's copy.}} The other copy is read again first; if it has changed too, nothing is written. This can't be undone.",
  "preservation.fixity.repair_confirm_label": "Put it back",
  "preservation.fixity.repair_reauth": "To put a damaged copy back",
  "preservation.fixity.repaired":
    "{location, select, second {The second location's copy} other {The files folder's copy}} of {name} was put back from the other copy, which was read again and found unchanged.",
  "preservation.fixity.repair_refused": "It wasn't put back: {problem}",
  // BagIt bags (T-144b5, D-547): Settings › Bags.
  "preservation.bags.title": "Bags (BagIt)",
  "preservation.bags.lead":
    "A bag is one file holding records, their files and their preservation history in the BagIt format (RFC 8493), with two checksums for every file, for an offsite copy or for another preservation system. The background job makes it within a few minutes.",
  "preservation.bags.not_permitted": "Only system managers can make bags.",
  "preservation.bags.unreadable": "The bags couldn't be read: {problem}",
  "preservation.bags.unavailable":
    "Bags can't be made on this server: they are written beside the backups, and the backup folder can't be used. The Backups tab says why.",
  "preservation.bags.reauth": "To make a bag or change the bag setting",
  "preservation.bags.make_title": "Make a bag",
  "preservation.bags.what": "What it holds:",
  "preservation.bags.what.site": "Everything the public sees on {site}",
  "preservation.bags.what.full": "Every record and file (a full bag, staff data included)",
  "preservation.bags.what.record":
    "{scope, select, collection {A collection and what is filed under it} other {One record}} ({contents, select, full {full} other {public}}), {record}",
  "preservation.bags.make": "Make the bag",
  // "Make a bag" on a record's screen (S-539).
  "preservation.bags.record.lead":
    "One file holding this record, its files and their preservation history in the BagIt format, for an offsite copy or for another preservation system. A public bag holds only what is published on this site.",
  "preservation.bags.record.unit_lead":
    "One file holding this unit, or this unit with everything filed under it and its finding aid (EAD), in the BagIt format, for an offsite copy or for another preservation system. A public bag holds only what is published on this site.",
  "preservation.bags.record.choice":
    "{scope, select, collection {This unit and everything filed under it} other {This record and its files}}, {contents, select, full {with every field and file (a full bag, staff data included)} other {as the public sees it}}",
  "preservation.bags.record.asked":
    "Asked for. The background job makes the bag within a few minutes; download it from the Bags settings.",
  "preservation.bags.record.nothing_to_choose":
    "This site has no public address on this server yet, and full bags are turned off, so there is nothing to make a bag of.",
  "preservation.bags.record.see_all": "Bags asked for, and the full bags setting",
  "preservation.bags.nothing_to_choose":
    "No site has a public address on this server yet, and full bags are turned off, so there is nothing to make a bag of.",
  "preservation.bags.one_at_a_time":
    "One bag is made at a time: the next can be asked for when this one is done.",
  "preservation.bags.asked":
    "Asked for. The background job makes the bag within a few minutes; this list shows when it is ready.",
  "preservation.bags.in_progress": "A bag is being made. Ask for the next when it is done.",
  "preservation.bags.conflict":
    "Someone else changed the setting meanwhile. The page shows theirs now.",
  "preservation.bags.full_title": "Full bags",
  "preservation.bags.full_is_off":
    "Full bags are off: bags hold only what the public sees. A full bag holds every field and file, staff-only and donor details included, so only turn them on if bags will be kept somewhere as safe as the backups.",
  "preservation.bags.full_is_on":
    "Full bags are on: a system manager can make a bag of every record and file, staff-only and donor details included. Downloading one needs a two-step sign-in method.",
  "preservation.bags.turn_on": "Turn full bags on",
  "preservation.bags.turn_off": "Turn full bags off",
  "preservation.bags.full_on": "Full bags are on.",
  "preservation.bags.full_off": "Full bags are off.",
  "preservation.bags.list_title": "Bags asked for",
  "preservation.bags.none": "No bag has been asked for yet.",
  "preservation.bags.state.waiting": "waiting for the background job",
  "preservation.bags.state.building": "being made",
  "preservation.bags.state.done": "ready",
  "preservation.bags.state.failed": "couldn't be made",
  "preservation.bags.state.removed": "no longer kept",
  "preservation.bags.asked_at": "asked for {when, date, medium}.",
  "preservation.bags.done_row":
    "{records, plural, one {# record} other {# records}}, {files, plural, one {# file} other {# files}} in all, {size}.",
  "preservation.bags.failed_row": "Why: {code}.",
  "preservation.bags.download": "Download",
  "preservation.bags.download_part": "Part {part} of {parts}",
  "preservation.bags.kept":
    "Finished bags are kept for 14 days, then deleted from the server. A large bag downloads in parts: put the parts back together in order (on a Mac or Linux, cat part-* > bag.tar) before unpacking it.",
  "preservation.history.copy":
    "Preservation copy: a baseline TIFF, {width} × {height} pixels, {size}, made {when, date, medium}. The original is kept as it was.",
  "preservation.history.copy_download": "Download the preservation copy",
  "preservation.history.caption": "Events, newest first",
  "preservation.history.col.when": "When",
  "preservation.history.col.event": "Event",
  "preservation.history.col.outcome": "Outcome",
  "preservation.history.col.by": "By",
  "preservation.history.col.found": "Found",
  "preservation.history.type":
    "{type, select, ingestion {Stored} virus_check {Virus scan} format_identification {Format identified} fixity_check {Fixity check} replication {Copied to the second location} migration {Preservation copy made} validation {Checked against its format} other {Other}}",
  "preservation.history.outcome":
    "{outcome, select, success {Done} failure {Problem found} other {Couldn't be done}}",
  "preservation.history.agent.person": "A former staff member",
  "preservation.history.agent.oculus": "Oculus",
  "preservation.history.found_format":
    "{name} (PRONOM ID {puid}; {risk, select, preferred {preferred} acceptable {acceptable} at_risk {at risk} other {not identified}}).",
  "preservation.history.fixity_failure":
    "{location, select, second {In the second location: } other {}}{failure, select, mismatch {The stored copy had changed.} missing {The stored copy was missing.} other {The stored copy couldn't be read.}}",
  "preservation.history.signature": "Virus found: {signature}.",
  "preservation.history.scan_failure":
    "{failure, select, timeout {The scanner took too long.} unavailable {The scanner couldn't be reached.} too_large {Too large for the scanner.} other {The scan couldn't be finished.}}",
  "preservation.history.related": "The copy's checksum starts {content}.",
  "preservation.history.more":
    "Only the 500 most recent events are shown; the PREMIS download holds the same.",
  // Old maps laid over today's (T-215).
  "oldmap.title": "Old map over today's",
  "oldmap.help":
    "If this picture is an old map, visitors can see it laid over today's map and fade between the two. Nothing shows until you press “Show to visitors”.",
  "oldmap.status.none": "Not lined up",
  "oldmap.status.hidden": "Lined up, not shown to visitors",
  "oldmap.status.shown": "Shown to visitors",
  "oldmap.picture": "Picture",
  "oldmap.picture_lined_up": "{name} (lined up)",
  "oldmap.now_shown": "Shown to visitors.",
  "oldmap.now_hidden": "Lined up, but not shown to visitors yet.",
  "oldmap.covers":
    "It covers about {across} by {down} miles, from {points, plural, one {# matched point} other {# matched points}}.",
  "oldmap.fit":
    "On average the points are within {feet} feet of an even fit. A large number can mean one point is in the wrong place.",
  "oldmap.out_of_date":
    "The picture was turned or cropped after it was lined up, so visitors don't see it over today's map. Line it up again.",
  "oldmap.open": "Open the page visitors see",
  "oldmap.show": "Show to visitors",
  "oldmap.hide": "Hide from visitors",
  "oldmap.remove": "Remove the matching",
  "oldmap.remove_title": "Remove how this map is lined up?",
  "oldmap.remove_help":
    "The picture stays. To lay it over today's map again, you would have to line it up again.",
  "oldmap.line_up": "Line it up",
  "oldmap.line_up_again": "Line it up again",
  "oldmap.step_open": "Open the Allmaps Editor, a free website that needs no account:",
  "oldmap.editor": "Allmaps Editor (opens in a new tab)",
  "oldmap.step_address":
    "Give it this picture's address. The picture must be published on the site first.",
  "oldmap.step_no_site":
    "This site has no public address yet, so the editor can't open the picture.",
  "oldmap.step_points":
    "Match at least three spots that are on both maps, such as street corners, spread over the whole map. More spots fit better.",
  "oldmap.step_paste":
    "Copy the map's Georeference Annotation from the editor, or save it as a file, and bring it here.",
  "oldmap.paste": "Georeference Annotation",
  "oldmap.save": "Save",
  "oldmap.choose": "Choose a file",
  "oldmap.done_saved": "Saved. Check what it covers, then press “Show to visitors”.",
  "oldmap.done_saved_shown": "Saved. Visitors see the new fit now.",
  "oldmap.done_shown": "Visitors can now see this map over today's.",
  "oldmap.done_hidden": "Visitors no longer see this map over today's.",
  "oldmap.done_removed": "Removed. The picture is as it was.",
  "oldmap.problem.not_json":
    "This isn't a Georeference Annotation. Copy all of it, from its first curly bracket to its last.",
  "oldmap.problem.not_georeference":
    "This isn't a Georeference Annotation Oculus can read. In the editor, use its export for the whole annotation.",
  "oldmap.problem.too_long": "This is too long to be one map's annotation.",
  "oldmap.problem.too_many_maps": "One picture can hold at most 20 maps.",
  "oldmap.problem.too_many_points": "A map can have at most 500 matched points.",
  "oldmap.problem.outline_too_long": "The map's outline has too many corners. Draw a simpler one.",
  "oldmap.problem.too_few_points":
    "There are too few matched points for the way this map is bent. Match a few more, at least three.",
  "oldmap.problem.points_in_line":
    "The matched points are in one line, or all in one spot. Add points spread over the whole map.",
  "oldmap.problem.not_on_earth":
    "A matched point is far from where it should be. Check each point in the editor.",
  "oldmap.problem.other_file":
    "This annotation was made for another picture in Oculus. Choose that picture, or line this one up.",
  "oldmap.problem.other_picture":
    "This annotation was made for a picture of another shape. Line this picture up itself.",
  "oldmap.problem.picture_too_large":
    "This picture is larger than Oculus can show (50 million dots), so it can't be laid over a map. Upload a smaller copy.",
  "oldmap.problem.no_picture": "The picture can't be read just now. Try again in a little while.",
  "oldmap.problem.version_conflict":
    "Someone else changed this just now. What is here is their change; make yours again if you still want it.",
  "oldmap.problem.not_permitted": "You don't have permission to change this.",
  // Publishing a record with a recording that has no captions (T-141e2, D-522).
  "records.no_captions.title": "Publish without captions?",
  "records.no_captions.lead":
    "People who are deaf or hard of hearing follow a recording through its captions. You can add them on the recording's Play panel, or publish now and add them later.",
  "records.no_captions.confirm": "Publish anyway",
  "records.no_captions.cancel": "Don't publish yet",
  "adjust.straighten_group": "Straighten",
  "adjust.straighten": "Straighten (degrees clockwise, -45 to 45; a crop is taken off)",
  "audit.two_step_reset.lost_code_link":
    'Reset their own two-step sign-in with the "Lost your code?" link emailed to them',
  "audit.sign_in_picture.chosen": "Chose {record} as a picture for the sign-in screens",
  "audit.sign_in_picture.credit_changed":
    "Changed the credit line of {record} on the sign-in screens",
  "audit.sign_in_picture.removed": "Took {record} off the sign-in screens",
  "settings.sign_in.lost_code": "Allow resetting a lost code by email",
  "settings.sign_in.lost_code_help":
    "After the right password, the code screen offers \"Lost your code?\": a link to the account's own address that, opened within 30 minutes, stops the old authenticator app or emailed codes and the recovery codes and starts a new set-up. The person and the system managers are told. It needs Oculus's email to be set up.",
  "settings.sign_in.lost_code_warning":
    "With this on, anyone who knows a staff member's password and can read their email can get in, system managers included, and whoever holds the database's password can reset anyone's two-step sign-in (and turn this back on). Turn it off to have people use their recovery codes or ask a system manager instead.",
  // Single sign-on (T-156b, D-417).
  "auth.signin.provider": "Sign in with {label}",
  "auth.signin.provider_busy": "Going to {label}…",
  "auth.signin.or": "Or with your email address and password",
  "auth.signin.provider_failed":
    "That sign-in didn't work. Only people who already have an Oculus account and an authenticator app can sign in this way. Try again, or sign in with your password.",
  "auth.signin.confirm_title": "Confirm it's you",
  "auth.signin.confirmed":
    "That worked. Close this tab, go back to the page you were on, and type your Oculus code there.",
  "auth.signin.not_confirmed":
    "That didn't confirm it's you. Close this tab and enter your Oculus password on the page you were on instead. If this keeps happening, your organization's account may not tell Oculus when you last signed in there.",
  "settings.providers.title": "Sign in with your organization's accounts",
  "settings.providers.lead":
    "Let people sign in with their Google Workspace, Microsoft Entra ID or other OpenID Connect accounts instead of their Oculus password. Oculus's own code is still asked for after it, so only people with an authenticator app can sign in this way. Accounts are still made and invited here, and matched by their email address; roles don't change.",
  "settings.providers.callback":
    "When you register Oculus with the provider, give this address to return to: {address}",
  "settings.providers.none": "No providers yet.",
  "settings.providers.on": "On",
  "settings.providers.off": "Off",
  "settings.providers.domains": "For {domains}",
  "settings.providers.add": "Add a provider",
  "settings.providers.edit": "Change",
  "settings.providers.remove": "Remove",
  "settings.providers.remove_confirm": "Remove {label} for good",
  "settings.providers.cancel": "Cancel",
  "settings.providers.save": "Save provider",
  "settings.providers.label": "Name on the sign-in button",
  "settings.providers.issuer": "Issuer",
  "settings.providers.issuer_help":
    "The provider's https address as its set-up page names it: https://accounts.google.com for Google, https://login.microsoftonline.com/<your tenant ID>/v2.0 for Microsoft.",
  "settings.providers.client_id": "Client ID",
  "settings.providers.secret": "Client secret",
  "settings.providers.secret_new": "Replace the client secret",
  "settings.providers.secret_help":
    "At least 16 characters. Stored encrypted and never shown again.",
  "settings.providers.secret_kept":
    "A secret ending in {hint} is stored. Leave this empty to keep it. A new issuer or client ID needs its own.",
  "settings.providers.domains_label": "Email domains",
  "settings.providers.domains_help":
    "Whose people may sign in this way, separated by spaces or commas, such as example.org.",
  "settings.providers.enabled": "On: offered on the sign-in screen",
  "settings.providers.trust": "Our organization manages the addresses this provider gives",
  "settings.providers.trust_warning":
    "Tick this only for a provider that sends no proof that an address was checked (Microsoft Entra ID) and only for your own tenant: anyone who can change a person's address there could then sign in as them, if they also had that person's authenticator app.",
  "settings.providers.reauth": "To change how people sign in",
  "settings.providers.loading": "Loading…",
  "auth.code.lost": "Lost your code?",
  "auth.code.lost_sent":
    "If this account can start over by email, a link is on its way to its own address. Open it within 30 minutes. Opening it stops your old codes and recovery codes from working.",
  "auth.code.lost_no_mail":
    "Lost your code? Use one of your recovery codes, or ask a system manager to reset your two-step sign-in.",
  "auth.setup.lost": "Lost the email? Send a link to start over",
  "auth.setup.from_lost_link":
    "Your old two-step sign-in was reset by the link from your email. Set up a new one now.",
  "auth.lost.title": "Starting your two-step sign-in over",
  "auth.lost.working": "Checking the link from your email…",
  "auth.lost.sign_in_first":
    "Sign in with your password in this browser to use the link from your email.",
  "auth.lost.dead_title": "This link can't be used",
  "auth.lost.dead_intro": "Two-step sign-in wasn't changed.",
  "auth.lost.not_valid":
    "It may have expired, been used already, or been replaced by a newer one. Sign in and ask for a new one.",
  "auth.lost.no_link": "This page needs the link from the email.",
  // Visitors' sign-in with a Google or Microsoft account (S-655).
  "visitor_providers.title": "Google and Microsoft accounts",
  "visitor_providers.help":
    "Visitors can also sign in with a Google or Microsoft account, beside the emailed code. They get in only with an email address that Google or Microsoft has checked is theirs, and never get any staff access.",
  "visitor_providers.on": "{provider}: visitors can sign in with it.",
  "visitor_providers.off": "{provider}: off.",
  "visitor_providers.not_ready":
    "{provider}: not set up. A system manager enters your organization's details for it first.",
  "visitor_providers.turn_on": "Turn on {provider}",
  "visitor_providers.turn_off": "Turn off {provider}",
  "visitor_providers.site_off": "It counts only while visitors can sign in on this site.",
  "visitor_providers.enter": "Enter the details for {provider}",
  "visitor_providers.change": "Change the details for {provider}",
  "visitor_providers.form": "Your organization's app at {provider}",
  "visitor_providers.shared": "The same details serve every site of your organization.",
  "visitor_providers.callback": "Address to register with {provider} for this site: {address}",
  "visitor_providers.no_callback":
    "This site has no public address yet, so it can't be registered.",
  "visitor_providers.microsoft_claims":
    "In the app's manifest at Microsoft, add email and xms_edov to the ID token's optional claims. Without them every Microsoft sign-in is refused.",
  "visitor_providers.client_id": "Client ID",
  "visitor_providers.secret": "Client secret",
  "visitor_providers.secret_help": "Kept sealed and never shown again.",
  "visitor_providers.secret_kept":
    "Leave it empty to keep the one that ends in {hint}. A new client ID needs its own.",
  "visitor_providers.save": "Save the details",
  "visitor_providers.cancel": "Cancel",
  "visitor_providers.remove": "Remove the details for {provider}",
  "visitor_providers.remove_confirm":
    "Remove {provider} for every site, and sign out everyone who came by it",
  "visitor_providers.reauth": "To change how visitors sign in",
  // The template editor's public opt-in for money, email and phone fields (S-296, D-463).
  "templates.public_opt_in.label": "Allow this field on public pages",
  "templates.public_opt_in.locked":
    "Money, email addresses and phone numbers are staff only unless you allow this field on public pages below.",
  "templates.public_opt_in.on":
    "Choose Public above to show it once published: for your organization's own contact details or a sale price, never a private person's.",
  "templates.public_opt_in.off":
    "Staff only. Allow it only for your organization's own contact details or a price you mean to publish.",
  // Exhibition history on public item pages (S-274).
  "search.exhibition_history": "Show the exhibitions an object was in on its public page",
  "search.exhibition_history_help":
    "Each exhibition's title and its opening and closing days, once it has been installed. Never its curators, notes, cases or positions.",
  // Design › Search and sharing › Show on other websites (T-167, D-493).
  "embed.title": "Show on other websites",
  "embed.lead":
    "Let another website, such as your organization's WordPress site, show this site's search, newest records, a collection or one item in a frame. Only what this site already shows the public appears, and every record opens here in a new tab.",
  "embed.origins": "Websites that may show this site",
  "embed.origins_help":
    "One address a line, such as https://www.example.org (https only, no page after the name). At most {max}. Save to apply.",
  "embed.off": "No website is listed, so no other website can show this site.",
  "embed.kind": "What to show",
  "embed.kind.search": "Search the collection",
  "embed.kind.browse": "Newest records",
  "embed.kind.set": "One collection",
  "embed.kind.item": "One item",
  "embed.set": "The collection's name",
  "embed.set_help": "As its records show it under Collection on the public site.",
  "embed.item": "The item's ID",
  "embed.item_help": "The ID at the end of the item's public address (…/records/ID).",
  "embed.code": "Embed code",
  "embed.code_help":
    "Paste it into a Custom HTML block or an HTML widget on a website listed above. It works only there, after you save.",
  "embed.code_waiting": "Fill in the box above to get the embed code.",
  "embed.no_address":
    "This site has no public address yet, so there's no embed code. A system manager gives it one under System settings › Sites.",
  "embed.frame_title": "{site}'s collection",
  // A research request from the public site made into reading-room requests (T-198f).
  "research_request.open": "Make reading-room requests",
  "research_request.title": "Reading-room requests from this research request",
  "research_request.lead":
    "Choose who is asking, then the boxes, folders or items they want. Each becomes a request waiting in Checkouts, and this submission is archived.",
  "research_request.add_researcher": "Add {name} as a new researcher",
  "research_request.researcher": "Researcher: {name}",
  "research_request.record": "Box, folder or item asked for",
  "research_request.none_yet": "Nothing chosen yet.",
  "research_request.remove": "Remove {title}",
  "research_request.send":
    "{count, plural, =0 {Make the requests} one {Make # request} other {Make # requests}}",
  "research_request.note": "From the public site's research request of {day}",
  "research_request.done": "The requests are waiting in Checkouts, and the submission is archived.",
  // A holding institution block (S-492).
  "pages.block.institution": "Holding institution",
  // A record's recordings to play, or its files to download (T-200d3).
  "pages.block.recordfiles": "Recording or files",
  "pages.recordfiles.record": "The record's ID",
  "pages.recordfiles.record_help":
    "The recording, document or item. Its files show here only while it is public.",
  "pages.recordfiles.show": "What to show",
  "pages.recordfiles.play": "Its recordings, to play here",
  "pages.recordfiles.download": "All its files, to download",
  "pages.block.recordmap": "Records map",
  "pages.recordmap.heading_help": 'Left empty: "The collection on a map".',
  "pages.recordmap.help":
    "Every record public on this site that has a position on a map, grouped where they are close together, with type and decade filters and a list beside the map. Blurred positions stay blurred and hidden ones are left out.",
  "pages.recordmap.linked_places": "Use linked places' positions",
  "pages.recordmap.linked_places_help":
    "A record with no position of its own is shown at the first public place it names, when its public page names that place. The map provider then sees where those places are.",
  "pages.institution.record": "The holding institution record's ID",
  "pages.institution.record_help":
    "A published record made with the Holding institution (ISDIAH) fields: its address, contact, opening times, access, accessibility and holdings show here.",
  "pages.institution.heading_help": "The record's title when empty.",
  // A "Random items" block (S-189b).
  "pages.block.random": "Random items",
  "pages.random.heading": 'Heading (optional; "From the collection" when empty)',
  "pages.random.count": "How many records",
  "pages.random.count_help":
    "1 to {max}: different ones, picked at random, each time someone opens the page.",
  "pages.random.kind": "Kind of record",
  "pages.random.kind_any": "Any",
  "pages.random.kind_object": "Objects",
  "pages.random.kind_archival_unit": "Archival units",
  "pages.random.kind_agent": "People and organizations",
  "pages.random.kind_place": "Places",
  "pages.random.kind_event": "Events",
  "pages.random.lead":
    "A few of the site's public records at random, as cards with their pictures, like the home page's \"From the collection\". Only records public on this site are ever shown.",
  // Widget and section packs, and the directory of themes and packs (T-123b, T-123c, D-283).
  "packs.title": "Packs of sections and widgets",
  "packs.lead":
    "Ready-made sections and widgets for the page builder, made only of the builder's own widgets and the theme's colours and sizes. Every pack is checked before it is installed; nothing in one can run code or link anywhere.",
  "packs.none": "No packs are installed.",
  "packs.unreadable":
    "This pack can't be read by this version of Oculus. Install a newer version of it.",
  "packs.version": "Version {version}, {count, plural, one {# preset} other {# presets}}",
  "packs.install_file": "Install a pack from a file",
  "packs.open_directory": "Open the directory",
  "packs.directory_title": "Directory of themes and packs",
  "packs.directory_loading": "Opening the directory…",
  "packs.directory_empty": "The directory lists nothing yet.",
  "packs.kind_pack": "Pack, version {version}",
  "packs.kind_theme": "Theme, version {version}",
  "packs.up_to_date": "Installed, this version.",
  "packs.install": "Install {name}",
  "packs.update": "Update {name} (installed: {version})",
  "packs.installed": "{name} is installed.",
  "packs.reauth_reason": "To install or remove a pack or a theme",
  "site_packs.title": "Ready-made sections for this site’s pages",
  "site_packs.lead":
    "Tick the packs to offer in this site’s page builder: they are in its Library, under Packs. Using a section copies it into the page, so changing this later never changes a page.",
  "site_packs.unread": "The ready-made sections couldn’t be listed just now.",
  "site_packs.save": "Save what the builder offers",
  "site_packs.saved": "Saved. The page builder offers these packs.",
  "packs.remove": "Remove {name}",
  "packs.remove_title": "Remove the pack {name}?",
  "packs.remove_help":
    "Pages that already use its sections keep them. Nobody can add them to a page from the pack any more, unless it is installed again.",
  "packs.remove_confirm": "Remove the pack",
  "packs.removed": "{name} is removed.",
  "audit.pack_removed": "Removed the pack “{name}”",
  // A site's Advanced design for the page builder (T-131f, D-247).
  "advanced_design.title": "Advanced design",
  "advanced_design.help":
    "Lets this site's pages use colours, sizes and spacing outside its theme in the page builder. Off, every choice comes from the theme and pages that fail accessibility checks can't be published.",
  "advanced_design.on_locked": "On for this site. Only a system manager can turn it off.",
  "advanced_design.off_locked": "Off for this site. Only a system manager can turn it on.",
  "advanced_design.turn_on": "Turn on Advanced design for this site",
  "advanced_design.warning":
    "Choices outside the theme can make pages hard or impossible to use for people with disabilities, and leave the site out of step with the ADA. The builder warns about each one, but won't stop it. Turn it on only if someone will check every warning.",
  "advanced_design.understood": "I understand, and someone will check every warning",
  "advanced_design.turning_off":
    "Pages keep their custom values, but a page holding one can't be published until each is replaced with one of the theme's values. The builder lists them.",
  "advanced_design.saved": "Saved.",
  "advanced_design.save": "Save Advanced design",
  // The page builder's words used outside it (T-131g, T-131p, T-131q); the rest are en-builder.ts.
  "builder.pages.builder_page": "This page is built in the page builder.",
  "builder.pages.open": "Open it in the builder",
  "builder.pages.open_in_builder": "Open in the page builder",
  // The switch-over (T-131u, D-247).
  "builder.pages.move_lead":
    "{count, plural, one {# page is} other {# pages are}} still kept the old way. Moving the whole site to the page builder keeps every page looking the same, and what each was is kept under its revisions.",
  "builder.pages.move": "Move the whole site to the page builder",
  "builder.pages.moved": "Every page is in the page builder now.",
  "builder.pages.moved_but": "Moved. These stayed as they were, and still show as before: {names}.",
  "builder.pages.save_first": "Save pages first, then open it in the builder.",
  "builder.pages.fix_in_builder":
    "Something on this page needs fixing: open it in the builder, where each problem is shown on its element.",
  "builder.hf.built": "This is built in the page builder.",
  "builder.hf.open_header": "Build the header in the page builder",
  "builder.hf.open_footer": "Build the footer in the page builder",
  "builder.hf.open_built_header": "Open the header in the builder",
  "builder.hf.open_built_footer": "Open the footer in the builder",
  // The main menu's drop-downs (T-131v, D-516).
  "page_list.find": "Find a page",
  "page_list.filter": "Which pages",
  "page_list.filter.all": "Every page",
  "page_list.filter.standard": "Standard pages",
  "page_list.filter.own": "Pages you added",
  "page_list.filter.hidden": "Hidden pages",
  "page_list.filter.draft": "Drafts",
  "page_list.none_added": "You haven't added any pages yet.",
  "page_list.none": "No page matches. Try another word or list.",
  "page_list.group.standard": "Standard pages",
  "page_list.group.hideable": "Standard pages you can hide",
  "page_list.group.record": "Record pages",
  "page_list.group.system": "System pages",
  "page_list.group.own": "Pages you added",
  "page_list.note.standard": "Every site has these. They can be changed but not removed.",
  "page_list.note.hideable":
    "Hide the ones you don't use. A hidden page also leaves the menu. Save and publish to make it so.",
  "page_list.note.record": "One layout is used for every record of that kind.",
  "page_list.note.system": "Shown only when they are needed.",
  "page_list.note.own": "Yours to change or remove.",
  "page_list.where.item": "Every item's page",
  "page_list.where.collection": "Every collection's page",
  "page_list.where.entity": "Every person's, group's and place's page",
  "page_list.where.not_found": "Any address with nothing there",
  "page_list.where.password": "Only when the site has a password",
  "page_list.where.restricted": "Only when the site is restricted",
  "page_list.state.live": "Live",
  "page_list.state.draft": "Draft",
  "page_list.state.unpublished": "Not published yet",
  "page_list.state.hidden": "Hidden",
  "page_list.start": "Start",
  "page_list.start_name": "Start {name}",
  "page_list.hide": "Hide",
  "page_list.hide_name": "Hide {name}",
  "page_list.show": "Show",
  "page_list.show_name": "Show {name}",
  "page_list.belongs": "Belongs to",
  "page_list.belongs.all": "The site or an exhibit",
  "page_list.belongs.site": "The site only",
  "page_list.belongs.exhibit": "One exhibit",
  "page_list.which_exhibit": "Which exhibit",
  "page_list.sort": "Order",
  "page_list.sort.order": "As added",
  "page_list.sort.name": "By name",
  "page_list.sort.address": "By address",
  "page_list.sort.changed": "Changed last first",
  "page_list.in_exhibit": "{where} · in {exhibit}",
  "page_list.shown_of": "Showing {shown} of {total}",
  "page_list.show_more": "Show more",
  "page_list.on_more": "On {where} and {count, plural, one {# more page} other {# more pages}}",
  "page_list.taken_off": "Taken off when you save: {names}",
  "exhibit.state.live": "Published",
  "exhibit.state.changed": "Published, with changes to publish",
  "exhibit.state.new": "Not published",
  "exhibit.publish": "Publish the exhibit",
  "exhibit.published": "Published. Visitors see the exhibit as it is here.",
  "exhibit.all_published": "Visitors see this exhibit as it is here.",
  "exhibit.discarded": "The exhibit's changes were thrown away.",
  "exhibit.discard_sure": "Throw away this exhibit's changes, its pages' with them?",
  "exhibit.discard_new_sure":
    "This exhibit isn't on the site. Move the whole of it to the Trash, where it stays for 30 days?",
  "exhibit.take_down": "Take it down",
  "exhibit.take_down_sure":
    "Visitors will no longer find this exhibit, its pages or any link to it. It is kept here as a draft.",
  "exhibit.take_down_yes": "Take it down now",
  "exhibit.take_down_no": "Leave it up",
  "exhibit.unseen": "Visitors see neither this exhibit nor any link to it until it is published.",
  "exhibit.coming_off": "Coming off the site",
  "exhibit.waits_new": "This exhibit isn't published yet.",
  "exhibit.waits_removed": "This exhibit comes off the site once this is published.",
  "exhibit.waits_changes":
    "{count, plural, one {# change to this exhibit isn't published yet} other {# changes to this exhibit aren't published yet}}. Visitors still see it as it was.",
  "exhibit.tab.overview": "Overview",
  "exhibit.tab.pages": "Pages",
  "exhibit.tab.header": "Header",
  "exhibit.tab.menus": "Menus",
  "exhibit.tab.look": "Colours and fonts",
  "exhibit.tab.card": "Card",
  "exhibit.card.lead":
    "This is what people click to open the exhibit, wherever its card is shown. To show it, add the Exhibit Card element to a page in the page builder.",
  "exhibit.card.photos": "Photos",
  "exhibit.card.photos_help":
    "Choose one, or up to {n} that fade from one to the next. With none, the first picture on the exhibit's main page is used.",
  "exhibit.card.add_photo": "Add a photo",
  "exhibit.card.pick_title": "Choose a photo for the card",
  "exhibit.card.pick_add": "Add to the card",
  "exhibit.card.photo_n": "Photo {n}",
  "exhibit.card.shows": "What photo {n} shows",
  "exhibit.card.shows_help": "For people who can't see it.",
  "exhibit.card.keep": "Keep in view",
  "exhibit.card.keep_top": "Top",
  "exhibit.card.keep_middle": "Middle",
  "exhibit.card.keep_bottom": "Bottom",
  "exhibit.card.earlier": "Move photo {n} earlier",
  "exhibit.card.remove": "Remove photo {n}",
  "exhibit.card.words": "Words",
  "exhibit.card.name": "Name",
  "exhibit.card.name_help": "Leave empty for the exhibit's title.",
  "exhibit.card.text": "Brief text",
  "exhibit.card.text_help": "Leave empty for the exhibit's summary.",
  "exhibit.card.button": "Link words",
  "exhibit.card.button_help": "Leave empty for \u201cSee the exhibit\u201d.",
  "exhibit.card.look": "Style",
  "exhibit.card.style": "Shape",
  "exhibit.card.style_top": "Photo on top",
  "exhibit.card.style_side": "Side by side",
  "exhibit.card.style_label": "Museum label",
  "exhibit.card.tone": "Behind the words",
  "exhibit.card.tone_dark": "Dark",
  "exhibit.card.tone_light": "Light",
  "exhibit.card.colors": "Colours and fonts",
  "exhibit.card.colors_own": "Match this exhibit",
  "exhibit.card.colors_site": "Match the main site",
  "exhibit.card.preview": "Preview",
  "exhibit.card.no_photo": "The first picture on the main page shows here",
  "exhibit.card.go": "See the exhibit",
  "exhibit.card.save": "Save card",
  "exhibit.look.lead":
    "This exhibit has the main site's colours and fonts until you change one here. The footer keeps the site's.",
  "exhibit.look.help":
    "Leave a colour empty to use the site's. Colours are written as # and six digits or letters a to f, for example #1d4f73. Saving checks that text stays readable on its background.",
  "exhibit.look.unreadable":
    "The main site's colours changed, and this exhibit's words can't be read well on them any more. Its pages have the site's colours and fonts until you change the colours here and publish.",
  "exhibit.look.site_color": "Site: {color}",
  "exhibit.look.site_font": "The site's ({font})",
  "exhibit.look.site_font_unknown": "The site's",
  "exhibit.look.clear": "Use the site's again",
  "exhibit.look.sites":
    "This exhibit is shown with the main site's header, menus, colours and fonts. Once it has its own header and menu, it can have its own colours and fonts too.",
  "exhibit.look.sites_only":
    "This exhibit is shown with the main site's header, menus, colours and fonts. A site manager can give it its own.",
  "exhibit.tab.review": "Send for review",
  "exhibit.editor.lead_only":
    "Everything here is only this exhibit's. Visitors see your changes once a site manager publishes them.",
  "exhibit.tab.publish": "Publish",
  "exhibit.editor.gone": "This exhibit isn't here. It may have been taken off.",
  "exhibit.editor.all": "All exhibits",
  "exhibit.editor.lead":
    "Everything here is only this exhibit's. Changes are kept as its draft until you publish it.",
  "exhibit.editor.parts": "This exhibit",
  "exhibit.saved": "Saved in the exhibit's draft. Publish it to show it.",
  "exhibit.overview.save": "Save overview",
  "exhibit.overview.link_names": "Link names to their records",
  "exhibit.overview.link_names_help":
    "The first time a page's text names a person, group or place that has a public record, the name becomes a link to it. You can also link words yourself in the page builder.",
  "exhibit.menu.title": "Want it in the main menu?",
  "exhibit.menu.open": "Go to the main menu editor",
  "exhibit.editors.title": "Who can edit only this exhibit",
  "exhibit.editors.help":
    "They see this exhibit's pages, header and menus, and nothing else of the site. They send it to you to publish.",
  "exhibit.editors.none": "Nobody. The site's managers can always edit it.",
  "exhibit.editors.who": "Person",
  "exhibit.editors.who_help":
    "People with an account in your organization. A system manager invites someone new under People.",
  "exhibit.editors.choose": "Choose a person",
  "exhibit.editors.nobody_else": "There is nobody else you can give it to.",
  "exhibit.editors.give": "Let them edit it",
  "exhibit.editors.given": "{name} can edit this exhibit and nothing else of the site.",
  "exhibit.editors.take": "Take it back",
  "exhibit.editors.take_name": "Take it back from {name}",
  "exhibit.editors.taken": "{name} can no longer edit it.",
  "exhibit.editors.reauth": "To change who can edit an exhibit",
  "exhibit.review.help":
    "A site manager looks at the exhibit and publishes it. You can still change it while it waits.",
  "exhibit.review.note": "Note to the site manager (optional)",
  "exhibit.review.note_help": "What is new, or what you are unsure of.",
  "exhibit.review.send": "Send it for review",
  "exhibit.review.sent_own": "Sent for review by {name} on {day}. A site manager will look at it.",
  "exhibit.review.sent": "{name} sent it to be published on {day}.",
  "exhibit.review.returned": "{name} sent it back on {day}.",
  "exhibit.review.changed_since": "It was changed since.",
  "exhibit.review.send_back": "Send it back",
  "exhibit.review.what_to_change": "What to change",
  "exhibit.review.what_to_change_help": "Whoever edits the exhibit reads this.",
  "exhibit.review.not_now": "Not now",
  "exhibit.header.picture_only":
    "A site manager chooses the picture at the top of the exhibit's pages.",
  "exhibit.header.sites_only":
    "This exhibit is shown with the main site's header and menus. A site manager can give it its own.",
  "exhibit.pages.deleted": "{name} will be deleted when you save.",
  "exhibits.of_site": "Exhibits of {site}",
  "my_exhibits.title": "Your exhibits",
  "my_exhibits.lead": "The exhibits of {site} you can edit. A site manager publishes them.",
  "header.home.own_site": "The home page has its own header",
  "header.home.own_exhibit": "The main page has its own header",
  "header.home.help":
    "For example, a tall picture there and none on the other pages. The menu and the header's other parts are the same on every page.",
  "header.home.elsewhere": "Header picture, on the other pages",
  "header.home.picture_site": "Header picture, on the home page",
  "header.home.picture_exhibit": "Header picture, on the main page",
  "header.stays.title": "While visitors scroll",
  "header.stays.menu": "The menu stays in view",
  "header.stays.help":
    "The part of the header with the menu stays at the top of the screen. On a phone that is the Menu button.",
  "header.versions.title": "Earlier versions of this header and its menus",
  "header.versions.help":
    "Every version visitors have seen is kept. One you bring back is a draft: nothing changes for visitors until you publish it.",
  "header.versions.none":
    "None yet. The first is kept when this header or its menus are published.",
  "header.versions.by": "{when}, {name}",
  "header.versions.live": "On the site now",
  "header.versions.bring_back": "Bring back as a draft",
  "header.versions.sure": "This replaces the header and menus you are working on.",
  "header.versions.replace": "Replace them",
  "header.versions.keep": "Keep mine",
  "header.versions.done": "The version of {when} is in the draft now. Look at it, then publish it.",
  "header.versions.left_out":
    "{count, plural, one {# link, element or picture was left out: the site no longer has what it showed.} other {# links, elements or pictures were left out: the site no longer has what they showed.}}",
  "header.versions.open": "Earlier versions of these menus and their header",
  "publish_date.open": "Publish on a set date",
  "publish_date.when": "Publish on",
  "publish_date.zone":
    "On your organization's clocks ({zone}). It goes public within a few minutes after.",
  "publish_date.set": "Set the date",
  "publish_date.set_anyway": "Set the date anyway",
  "publish_date.waits": "It will be published by itself on {when} ({zone}). Set by {name}.",
  "publish_date.changed":
    "It was changed after the date was set ({when}, {zone}), so it won't be published then. Look at the changes, then set the date again.",
  "publish_date.failed": "It wasn't published on {when} ({zone}).",
  "publish_date.again": "Keep the date with the changes",
  "publish_date.change": "Change the date",
  "publish_date.drop": "Take the date away",
  "publish_date.cancel": "Cancel",
  "publish_date.dropped": "The date was taken away. Nothing is published by itself.",
  "exhibit.preview.title": "Private preview link",
  "exhibit.preview.what":
    "Lets the board or a colleague see this exhibit before it is public, without signing in. Anyone with the link sees it as its draft is now. Items that aren't public, and pages still marked as drafts, stay out.",
  "exhibit.preview.no_address":
    "This site has no public address yet, so there is nowhere for the link to lead.",
  "exhibit.preview.none": "There is no link now.",
  "exhibit.preview.open": "A link made by {name} on {made} works until {ends}.",
  "exhibit.preview.made":
    "The link is ready. Copy it now: Oculus doesn't keep it, so it can't be shown again.",
  "exhibit.preview.copied": "Copied.",
  "exhibit.preview.lost":
    "If you no longer have the link, make a new one. The old one stops working.",
  "exhibit.preview.days": "A new link works for",
  "exhibit.preview.for_days": "{count, plural, one {# day} other {# days}}",
  "exhibit.preview.copy": "Copy the link",
  "exhibit.preview.make": "Make the link",
  "exhibit.preview.make_another": "Make a new link",
  "exhibit.preview.turn_off": "Turn it off",
  "exhibit.touch.title": "Touch screen in the museum",
  "exhibit.touch.what":
    "The same pages with large buttons, and no links that leave the exhibit. It goes back to the start when nobody is using it.",
  "exhibit.touch.after_publishing": "The link works once the exhibit is published.",
  "exhibit.touch.address": "Full link to open on the tablet",
  "exhibit.touch.lock":
    "Lock the tablet to that address with its own settings: Guided Access on an iPad, Screen pinning or a kiosk app on Android. Oculus can't lock the device.",
  "exhibit.touch.wait": "Go back to the start after",
  "exhibit.touch.minutes": "{count, plural, one {# minute} other {# minutes}}",
  "exhibit.touch.wait_help":
    "When nobody has touched it for this long, it asks “Are you still there?” and waits 30 seconds more.",
  "exhibit.touch.save": "Save touch screen",
  "exhibit.codes.title": "Signs and display cases",
  "exhibit.codes.what":
    "A QR code for the exhibit and for each of its pages, to print beside the objects. It opens the regular page on a visitor's phone.",
  "exhibit.codes.no_address":
    "This site has no public address yet, so there is nowhere for a code to lead.",
  "exhibit.codes.for": "QR code for",
  "exhibit.codes.exhibit": "The whole exhibit: {title}",
  "exhibit.codes.words": "Words under the code",
  "exhibit.codes.words_help": "Printed on the sign, not kept.",
  "exhibit.codes.words_usual": "Point your phone's camera here to read more.",
  "exhibit.codes.label": "QR code for {title}",
  "exhibit.codes.waits":
    "A printed code keeps working if the page's address changes. It opens nothing until the exhibit is published. Statistics counts its scans.",
  "exhibit.codes.print": "Print it",
  "exhibit.codes.print_all": "Print all {count, number}",
  "exhibit.codes.save": "Save as a picture",
  "exhibit.publish_help":
    "Only this exhibit goes public. The main site and other exhibits stay as they are.",
  "exhibit.pages_changed": "Its pages with changes to publish",
  "exhibit.header.menu": "The exhibit's menu",
  "exhibit.header.name": "Logo and exhibit name",
  "exhibit.header.back": "Link back to the main site",
  "exhibit.header.back_locked":
    "Every exhibit has a link back to the main site. You can move it and change its words, but not remove it.",
  "exhibit.header.back_help": "Leave it empty for “Back to” and the site's name.",
  "exhibit.header.help": "Shown on this exhibit's pages in place of the main site's header.",
  "exhibit.header.sites":
    "This exhibit is shown with the main site's header and menus. It can have its own, starting as a copy of the site's header with a menu of the exhibit's pages.",
  "exhibit.header.give": "Give it its own header and menu",
  "exhibit.header.save": "Save header",
  "exhibit.footer.title": "Footer",
  "exhibit.footer.help": "The footer is the main site's, the same on every page.",
  "exhibit.footer.open": "Edit it on the main site",
  "exhibit.menus.help":
    "These menus are only this exhibit's. Each link has a label and where it goes.",
  "exhibit.menus.main_help": "The main menu is always in the exhibit's header.",
  "exhibit.pages.help":
    "The main page opens the exhibit. The others are read in this order, at addresses under it.",
  "exhibit.pages.main": "Main page",
  "exhibit.pages.others": "Other pages, in order",
  "exhibit.pages.new": "New: save, then write it in the page builder.",
  "exhibit.pages.edit": "Edit {name} in the page builder",
  "exhibit.pages.comes_out":
    "{name} comes out of this exhibit and its menus when you save, and stays one of the site's pages.",
  "exhibit.pages.delete_too": "Delete the page too",
  "exhibit.pages.new_title": "Title of a new page",
  "exhibit.pages.add_new": "Add a new page",
  "exhibit.pages.existing": "Or a page the site has",
  "exhibit.pages.add_existing": "Put it in the exhibit",
  "exhibit.pages.change_main": "Use another page as the main page",
  "exhibit.pages.change_main_help": "The page that was the main page stays in the exhibit.",
  "exhibit.pages.save": "Save pages",
  "exhibit.of.menus": "Menus of an exhibit",
  "exhibit.of.header": "Header of an exhibit",
  "exhibit.of.help": "What is below is the main site's. Choose an exhibit to open its own.",
  "exhibits.create": "Create exhibit",
  "exhibits.places": "Where the exhibits are",
  "exhibits.place.site": "On the site",
  "exhibits.place.drafts": "Drafts",
  "exhibits.place.past": "Past exhibits",
  "exhibits.place.trash": "Trash",
  "exhibits.place_count": "{name} ({count})",
  "exhibits.place_note.site": "Visitors can see these on the Exhibits page.",
  "exhibits.place_note.drafts":
    "Saved, and not on the site. Anything you leave unfinished waits here, and only your team can see it.",
  "exhibits.place_note.past":
    "Off the site, but kept whole. Look through them any time, or put one back up. An exhibit moves here by itself the day after its last day on view.",
  "exhibits.place_note.trash":
    "Each one is erased for good 30 days after it was deleted. Its photos and records stay in the archive.",
  "exhibits.place_empty.site": "No exhibits are on the site right now.",
  "exhibits.place_empty.drafts": "There are no drafts.",
  "exhibits.place_empty.past": "There are no past exhibits.",
  "exhibits.place_empty.trash": "The Trash is empty.",
  "exhibits.page_count": "{count, plural, one {# page} other {# pages}}",
  "exhibits.days.always": "always on view",
  "exhibits.days.both": "on view {from} to {until}",
  "exhibits.days.from": "on view from {from}",
  "exhibits.days.until": "on view until {until}",
  "exhibits.about.site": "{pages}, {days}",
  "exhibits.about.drafts": "Last saved {when}, {pages} so far",
  "exhibits.about.past": "Moved here {day}, {pages}",
  "exhibits.about.past_days": "Was {days}, {pages}",
  "exhibits.about.trash":
    "Deleted {day}. Erased for good on {last}, in {count, plural, one {# day} other {# days}}",
  "exhibits.about.trash_due":
    "Deleted {day}. Its 30 days are over. If it is still here tomorrow, something on the site still links to it: press Delete forever now to see what.",
  "exhibits.changes_waiting": "Has changes to publish",
  "exhibits.edit": "Edit",
  "exhibits.edit_name": "Edit: {name}",
  "exhibits.keep_building": "Keep building",
  "exhibits.keep_building_name": "Keep building: {name}",
  "exhibits.look": "Look through it",
  "exhibits.look_name": "Look through it: {name} (opens a new tab)",
  "exhibits.to_past": "Move to past",
  "exhibits.to_past_name": "Move to past: {name}",
  "exhibits.past_sure": "Move {name} to Past exhibits?",
  "exhibits.past_what":
    "It comes off the site now. An old link to it says the exhibit has closed. All of it is kept, and you can put it back up any time.",
  "exhibits.past_yes": "Move it to past exhibits",
  "exhibits.delete": "Delete",
  "exhibits.delete_name": "Delete: {name}",
  "exhibits.delete_sure": "Move {name} to the Trash?",
  "exhibits.delete_live":
    "Visitors stop seeing it now. It stays in the Trash for 30 days, where you can put it back, and is then erased for good.",
  "exhibits.delete_unseen":
    "It stays in the Trash for 30 days, where you can put it back, and is then erased for good.",
  "exhibits.delete_pages": "{count, plural, one {Its page goes too} other {Its # pages go too}}",
  "exhibits.delete_only":
    "Its pages stay as pages of the site. The exhibit itself, with its header and menus, is gone at once and can't be put back.",
  "exhibits.delete_only_live":
    "Its pages stay as pages of the site. The exhibit itself comes off once you publish that, under Coming off the site below, and can't be put back.",
  "exhibits.delete_yes": "Delete it",
  "exhibits.back": "Put back on the site",
  "exhibits.back_name": "Put back on the site: {name}",
  "exhibits.back_sure": "Put {name} back on the site?",
  "exhibits.back_what": "Visitors see it again now, as it is here.",
  "exhibits.back_what_day":
    "Visitors see it again now, as it is here. Its last day, {day}, is over, so that day is taken off. Give it a new one in its Overview if it should close again.",
  "exhibits.back_yes": "Put it back",
  "exhibits.back_anyway": "Put it back anyway",
  "exhibits.out_of_trash": "Put back",
  "exhibits.out_of_trash_name": "Put back: {name}",
  "exhibits.erase": "Delete forever now",
  "exhibits.erase_name": "Delete forever now: {name}",
  "exhibits.erase_sure": "Erase {name} for good?",
  "exhibits.erase_what":
    "The exhibit and its pages can't be brought back after this. Its photos and records stay in the archive.",
  "exhibits.erase_yes": "Erase it for good",
  "exhibits.leave_it": "Leave it as it is",
  "exhibits.said.past": "{name} is in Past exhibits. Visitors no longer see it.",
  "exhibits.said.trash": "{name} was deleted.",
  "exhibits.said.back": "{name} is on the site again.",
  "exhibits.said.erased": "{name} was erased for good.",
  "exhibits.said.out_of_trash":
    "{name} is out of the Trash. If it had been on the site it is in Past exhibits, else in Drafts.",
  "exhibit.to_trash": "Move to the Trash",
  "exhibit.to_trash_yes": "Move it to the Trash",
  "exhibit.discarded_new": "The exhibit is in the Trash.",
  "exhibit.unseen_past":
    "This is a past exhibit: visitors don't see it. Publish it, or put it back from the list of exhibits, to show it again.",
  "exhibit.tab.editors": "Who can edit",
  "exhibit.editor.open_builder": "Open the builder",
  "exhibit.overview.words": "Name and description",
  "exhibit.overview.name": "Name",
  "exhibit.overview.description": "Description (optional)",
  "exhibit.menu.how":
    "Visitors already find every exhibit on the Exhibits page. To give this one its own link in the menu, open Design, then Menus, and choose the exhibit's main page there.",
  "exhibit.days.title": "When it is on view",
  "exhibit.days.from": "On view from",
  "exhibit.days.until": "On view until",
  "exhibit.days.none": "No day set",
  "exhibit.days.choose": "{which}: {day}. Choose a day",
  "exhibit.days.take_off": "Take this day off",
  "exhibit.days.close": "Close the calendar",
  "exhibit.days.month": "Month",
  "exhibit.days.year": "Year",
  "exhibit.days.help":
    "With no days it is always on view. The day after its last day, the exhibit leaves the site by itself and is kept in Past exhibits.",
  "exhibit.touch.end": "What to add to the end of the address",
  "exhibit.touch.no_address": "The full link shows here once the site has a public address.",
  "exhibit.touch.see": "See the touch screen",
  "copy_field.copy": "Copy",
  "copy_field.copied": "Copied",
  "copy_field.failed": "Your browser didn't allow that. Select the words and copy them yourself.",
  "exhibits.new": "New exhibit",
  "exhibits.new_help":
    "It starts with a main page, a first page, a header like the site's and a menu of its own. Visitors see nothing of it until you publish it.",
  "exhibits.new_title": "Name of the exhibit",
  "exhibits.new_from": "Main page (optional)",
  "exhibits.new_from_help":
    "Choose a page the site has to build the exhibit around it. Leave it empty to start with new pages.",
  "exhibits.first_page": "First page",
  "exhibits.menu_start": "Start",
  "exhibits.layout": "How its first page starts",
  "exhibits.layout.plain": "Plain",
  "exhibits.layout.plain_help": "Words to begin with, and nothing else.",
  "exhibits.layout.photo_essay": "Photo essay",
  "exhibits.layout.photo_essay_help": "Pictures with words beside them, down the page.",
  "exhibits.layout.timeline": "Timeline",
  "exhibits.layout.timeline_help": "Events in order along a line, each with its year.",
  "exhibits.layout.map_tour": "Map tour",
  "exhibits.layout.map_tour_help": "A map of places, then each stop with a picture.",
  "exhibits.layout.one_object": "One object in depth",
  "exhibits.layout.one_object_help": "A large picture, the facts, a detail, and what it tells us.",
  "exhibits.start.photo_lead": "[Say what these pictures are of, and why they belong together.]",
  "exhibits.start.photo_picture":
    "[Say what this picture shows, who is in it, and when it was taken.]",
  "exhibits.start.time_lead": "[Say what these years were about.]",
  "exhibits.start.time_date": "[Year]",
  "exhibits.start.time_event": "[What happened]",
  "exhibits.start.time_text": "[A sentence or two about it.]",
  "exhibits.start.map_lead": "[Say where the tour goes, then choose its places in the map below.]",
  "exhibits.start.map_title": "The stops",
  "exhibits.start.map_stop": "[Name of the stop]",
  "exhibits.start.map_text": "[Say what happened here, and what is left to see.]",
  "exhibits.start.object_title": "A closer look",
  "exhibits.start.object_lead": "[Say what this is, in a sentence anyone would understand.]",
  "exhibits.start.object_facts": "The facts",
  "exhibits.start.object_what": "What",
  "exhibits.start.object_this": "This one",
  "exhibits.start.object_made_in": "Made in",
  "exhibits.start.object_years": "[Year or years]",
  "exhibits.start.object_made_by": "Made by",
  "exhibits.start.object_maker": "[Maker]",
  "exhibits.start.object_made_of": "Made of",
  "exhibits.start.object_materials": "[Materials]",
  "exhibits.start.object_size": "Size",
  "exhibits.start.object_sizes": "[Height and width]",
  "exhibits.start.object_closer": "Look closer",
  "exhibits.start.object_detail": "[Point out one detail: a mark, a repair, a name.]",
  "exhibits.start.object_meaning": "What it tells us",
  "exhibits.start.object_story": "[Say who used it, and what it says about their lives.]",
  "exhibits.start.introduction": "[Say in a few sentences what this exhibit is about.]",
  "exhibits.start.first_text": "[Begin the story here.]",
  "exhibits.start.introduction_name": "Introduction",
  "exhibits.start.list_name": "List of the exhibit's pages",
  "exhibits.make": "Make the exhibit",
  "exhibits.find": "Find an exhibit",
  "exhibits.find_hint": "Part of its title",
  "exhibits.none_found": "No exhibit matches. Try another word.",
  "part_picker.type": "Type part of its name",
  "part_picker.none": "Nothing matches. Try another word.",
  "part_picker.gone": "One that is gone",
  "part_picker.more": "{count} more. Type to find it.",
  "page_list.home_back": "Use Oculus's own home page",
  "page_list.draft_check": "This page is still a draft. Publishing leaves it out.",
  "page_list.only_drafts":
    "{count, plural, one {# page is still a draft} other {# pages are still drafts}}, so visitors don't see {count, plural, one {it} other {them}}. Everything else is published.",
  "broken_links.title": "Broken links",
  "broken_links.lead":
    "Once a week Oculus tries every link on your published pages, menus, header and footer. A web address is listed after it fails twice.",
  "broken_links.loading": "Loading the broken links…",
  "broken_links.checking": "A check is under way. This list fills in as it goes.",
  "broken_links.checked": "Pages last read {when}.",
  "broken_links.not_yet": "Your pages haven't been checked yet. The first check starts by itself.",
  "broken_links.none": "No broken links found.",
  "broken_links.more": "There are more. Fix some of these and check again to see the rest.",
  "broken_links.again": "Check again",
  "broken_links.asked": "Asked for. The check runs in the background, so look back in a while.",
  "broken_links.no_words": "A link with no words",
  "broken_links.to_record": "Goes to a record on this site",
  "broken_links.to_page": "Goes to a page on this site",
  "broken_links.in_exhibit": "the menus and header of {name}",
  "broken_links.in_block": "the block {name}",
  "broken_links.in_menu": "the main menu",
  "broken_links.in_footer_menu": "the footer's menu",
  "broken_links.in_header": "the header",
  "broken_links.in_footer": "the footer",
  "broken_links.fix_in": "Fix in {name}",
  "broken_links.problem.not_found": 'The site answered "page not found" twice.',
  "broken_links.problem.server_error": "The site answered with an error twice.",
  "broken_links.problem.no_answer": "The site did not answer twice.",
  "broken_links.problem.certificate":
    "The site's security certificate is out of date or not its own.",
  "broken_links.problem.redirects": "The address keeps sending visitors on and never arrives.",
  "broken_links.problem.not_public": "Visitors can't open it, so they aren't shown this link.",
  "lesson.legend": "Lesson",
  "lesson.is": "This page is a lesson for a class",
  "lesson.lead":
    "Teachers find it on the site's Lessons page once it is published. What you build in the page builder shows between the goals and the activities.",
  "lesson.from": "Lowest grade",
  "lesson.to": "Highest grade",
  "lesson.kindergarten": "Kindergarten",
  "lesson.grade": "Grade {grade}",
  "lesson.subject": "Subject",
  "lesson.subject_help": "Such as History. Lessons with the same word are listed together.",
  "lesson.time": "Time needed",
  "lesson.time_help": "Such as Two 45-minute classes. Leave it empty to say nothing.",
  "lesson.goals": "Goals",
  "lesson.goals_help": "One on each line, 20 at most.",
  "lesson.activities": "Activities, in order",
  "lesson.activity": "Activity {n}",
  "lesson.activity_title": "What it is called",
  "lesson.activity_text": "What the class does",
  "lesson.add_activity": "Add an activity",
  "lesson.up": "Move activity {n} up",
  "lesson.down": "Move activity {n} down",
  "lesson.remove_activity": "Remove activity {n}",
  "lesson.records": "Records to use",
  "lesson.records_help": "Up to 12. A record shows on the page only while it is public.",
  "lesson.remove_record": "Remove {name}",
  "page_parts.arrange": "Arrange {name}",
  "page_parts.back": "Back to pages",
  "page_parts.no_such_page": "This page has no parts to arrange.",
  "page_parts.loading": "Loading the page…",
  "page_parts.title": "Elements",
  "page_parts.lead":
    "Drag the dots or use the arrows. Elements with a lock can move, but this page always keeps them.",
  "page_parts.locked": "Locked",
  "page_parts.why_locked": "This page always keeps it. You can move it, but not remove it.",
  "page_parts.filled_in": "Oculus fills this in.",
  "page_parts.words": "Wording",
  "page_parts.words_help": "Leave it empty for the usual wording.",
  "page_parts.words_type":
    "Leave it empty for the usual wording. {type} stands for what the record is, such as photograph.",
  "page_parts.up": "Move {name} up",
  "page_parts.down": "Move {name} down",
  "page_parts.moved": "{name} is now {n} of {count}.",
  "page_parts.take_off": "Remove this element",
  "page_parts.taken_off": "{name} was removed.",
  "page_parts.added": "{name} was added at the bottom.",
  "page_parts.add": "Add an element",
  "page_parts.add.heading": "Heading",
  "page_parts.add.text": "Text",
  "page_parts.add.links": "Links",
  "page_parts.add.media": "Picture",
  "page_parts.picture.image": "The picture",
  "page_parts.picture.loading": "Loading the site's pictures…",
  "page_parts.picture.none": "This site has no pictures yet. Add one under Media first.",
  "page_parts.picture.open_media": "Open Media",
  "page_parts.picture.gone":
    "This picture was removed from Media or can't be shown, so visitors don't see it. Choose another one, or remove this element.",
  "page_parts.picture.description": "What the picture shows",
  "page_parts.picture.description_help": "Read aloud to people who can't see it.",
  "page_parts.picture.caption": "Caption (optional)",
  "page_parts.picture.side": "Where it goes",
  "page_parts.picture.side_own": "On a line of its own",
  "page_parts.picture.side_left": "Left of the next element",
  "page_parts.picture.side_right": "Right of the next element",
  "page_parts.picture.side_help": "On a phone it is always above the next element.",
  "page_parts.sketch": "The page in outline",
  "page_parts.sketch_lead": "An element with nothing public to show is left off a page.",
  "page_parts.save": "Save this page",
  "page_parts.saved": "Saved in the draft. Publish it from Design to show it.",
  "page_parts.put_back": "Put it back as it was",
  "page_parts.put_back_done": "The elements are back in their usual places.",
  "page_parts.name.picture": "Picture or file viewer",
  "page_parts.name.title": "Title",
  "page_parts.name.part_of": "What it is part of",
  "page_parts.name.description": "Description",
  "page_parts.name.download": "Download button",
  "page_parts.name.actions": "Cite and Tell us more buttons",
  "page_parts.name.facts": "Main facts",
  "page_parts.name.rights_beside": "Rights beside the picture",
  "page_parts.name.book_place": "Its place in a book",
  "page_parts.name.photo_tags": "People in the photo",
  "page_parts.name.save": "Save to your lists",
  "page_parts.name.labels": "Cultural labels",
  "page_parts.name.community": "What the community says",
  "page_parts.name.recordings": "Recordings",
  "page_parts.name.about": "More about it",
  "page_parts.name.subjects": "Subjects",
  "page_parts.name.rights": "Rights",
  "page_parts.name.citations": "Citations",
  "page_parts.name.details": "Technical details and files",
  "page_parts.name.texts": "Text of its pages",
  "page_parts.name.seen": "Seen in (exhibits)",
  "page_parts.name.newspaper": "Newspaper issues",
  "page_parts.name.contents": "Contents list",
  "page_parts.name.related": "Related records",
  "page_parts.name.photos_of": "Photos they are in",
  "page_parts.name.transcribe": "Help transcribe link",
  "page_parts.name.messages": "Do you know more? link",
  "page_parts.name.reading": "How to read our records link",
  "page_parts.name.more_from": "More from this collection",
  "page_parts.words_site":
    "Leave it empty for the usual wording. Keep {site}: it stands for the site's name, which this page always shows.",
  "page_parts.name.list": "The list",
  "page_parts.name.page_numbers": "Page numbers",
  "page_parts.name.heading": "What was found, and the two views",
  "page_parts.name.filters": "Filters",
  "page_parts.name.sort": "Sort",
  "page_parts.name.results": "Results",
  "page_parts.name.explore": "Ways to explore",
  "page_parts.name.browse_all": "Link to browse everything",
  "page_parts.name.letters": "Letters A to Z",
  "page_parts.name.past": "Past exhibits",
  "page_parts.name.word_lists": "Word lists",
  "page_parts.name.contact": "Link to Contact",
  "page_parts.name.lead": "Introduction",
  "page_parts.name.search": "Search box",
  "page_parts.name.advanced": "Advanced search",
  "page_parts.name.tries": "Subjects to try",
  "page_parts.name.types": "Browse links",
  "page_parts.name.random": "From the collection",
  "page_parts.name.recent": "Recently added",
  "page_parts.name.decades": "Decades",
  "page_parts.name.message": "Message",
  "page_parts.name.account": "Sign-in link",
  "page_parts.name.home": "Link home",
  "page_parts.name.form": "Password box",
  "page_parts.name.ask": "Who to ask for the password",
  "standard_pages.name.home": "Home",
  "standard_pages.name.browse": "Browse",
  "standard_pages.name.search": "Search",
  "standard_pages.name.collections": "Collections",
  "standard_pages.name.subjects": "Subjects",
  "standard_pages.name.people": "People",
  "standard_pages.name.places": "Places",
  "standard_pages.name.about": "About us",
  "standard_pages.name.contact": "Contact",
  "standard_pages.name.reading": "How to read our records",
  "standard_pages.name.privacy": "Privacy",
  "standard_pages.name.terms": "Terms of use",
  "standard_pages.name.accessibility": "Accessibility",
  "standard_pages.name.exhibits": "Exhibits",
  "standard_pages.name.news": "News",
  "standard_pages.name.events": "Events",
  "standard_pages.name.books": "Books",
  "standard_pages.name.newspapers": "Newspapers",
  "standard_pages.name.dictionary": "Dictionary",
  "partners.link": "Partner collections",
  "partners.back": "Site settings",
  "partners.title": "Partner collections",
  "partners.lead":
    "Records of other organizations, shown on this site apart from your own, with their written permission. Each one is credited and opens on its owner's website.",
  "partners.list": "Partners",
  "partners.none": "No partners yet. Visitors see nothing of this until a partner is turned on.",
  "partners.is_on": "On",
  "partners.is_off": "Off",
  "partners.off": "Off. Nothing is collected and visitors don't see it.",
  "partners.off_no_permission": "Off. Record its written permission before turning it on.",
  "partners.records": "{count, plural, =0 {No records yet.} one {# record.} other {# records.}}",
  "partners.collecting": "Collecting now, a few at a time.",
  "partners.waiting": "On. Its records will be collected soon, in the background.",
  "partners.collected": "Last collected {when}.",
  "partners.problem.no_answer":
    "Its address doesn't answer, or sends on to another address. Oculus will try again.",
  "partners.problem.not_found":
    "There is nothing at its address. Check it with the partner. Oculus will try again.",
  "partners.problem.server_error": "The partner's server has a fault. Oculus will try again.",
  "partners.problem.not_oai":
    "What answers isn't an OAI-PMH list. Check the address with the partner. Oculus will try again.",
  "partners.problem.refused":
    "The partner's server refused. Check the address and the set with the partner. Oculus will try again.",
  "partners.problem.busy": "The partner's server asked Oculus to wait. It will try again.",
  "partners.problem.too_large":
    "It has more than 20,000 records, too many for this server, so none are shown. Ask the partner for a smaller set.",
  "partners.permission_line": "Permission: {by}, {on}. {document}",
  "partners.permission_open": "Open the document's record",
  "partners.turn_on": "Turn on",
  "partners.turn_on_named": "Turn on {name}",
  "partners.turn_off": "Turn off",
  "partners.turn_off_named": "Turn off {name}",
  "partners.collect": "Collect again",
  "partners.collect_named": "Collect again from {name}",
  "partners.change": "Change",
  "partners.change_named": "Change {name}",
  "partners.remove": "Remove",
  "partners.remove_named": "Remove {name}",
  "partners.remove_title": "Remove {name}?",
  "partners.remove_why":
    "{count, plural, =0 {Nothing has been collected from it.} one {The record collected from it is deleted here.} other {The # records collected from it are deleted here.}} Nothing changes at the partner's own website.",
  "partners.done_on": "{name} is on. Its records will be collected in the background.",
  "partners.done_off": "{name} is off. Visitors no longer see its records.",
  "partners.done_collect": "Oculus will ask {name} for its records at the next background run.",
  "partners.done_remove": "{name} is removed, with everything collected from it.",
  "partners.saved": "{name} is saved.",
  "partners.where":
    "Visitors find them on the page Partner collections, at /partners. Add it to a menu in Design, under Menus.",
  "partners.where_none":
    "While no partner is on, visitors have no page Partner collections. If a menu links to it, take that link out.",
  "partners.add": "Add a partner",
  "partners.change_title": "Change {name}",
  "partners.name": "Partner's name",
  "partners.home": "Partner's website",
  "partners.home_help": "Where visitors go to learn more, such as https://example.org.",
  "partners.about": "About the partner",
  "partners.about_help": "A few words visitors see. Leave a blank line between paragraphs.",
  "partners.credit": "Credit line",
  "partners.credit_help": "Shown with each of its records, in the words the partner asked for.",
  "partners.from": "Where its records come from",
  "partners.base": "OAI-PMH address",
  "partners.base_help":
    "The partner's librarian or archivist can give you this. It starts with https://.",
  "partners.set": "Only this set",
  "partners.set_help":
    "Leave empty for everything, or give the set's name when permission covers only part.",
  "partners.permission": "Written permission",
  "partners.permission_help": "Needed before the partner can be turned on. Visitors never see it.",
  "partners.permission_by": "Who gave it",
  "partners.permission_on": "Date given",
  "partners.permission_on_help": "Year, month, day, such as 2026-12-28.",
  "partners.permission_document": "Which document, and where it is kept",
  "partners.permission_document_help": "Such as: Letter from the director, in the Partners folder.",
  "partners.permission_record": "Its record in Oculus",
  "partners.permission_record_help":
    "If you filed a scan of it in Oculus, paste that record's address.",
  "partners.moving":
    "Changing where its records come from turns the partner off and removes what was collected. Check that the permission covers the new address, then turn it on again.",
  "partners.save": "Save",
  "partners.history": "Changes",
  "partners.event_added": "{when}: {by} added {name}.",
  "partners.event_changed": "{when}: {by} changed {name}.",
  "partners.event_turned_on": "{when}: {by} turned on {name}.",
  "partners.event_turned_off": "{when}: {by} turned off {name}.",
  "partners.event_removed": "{when}: {by} removed {name}.",
  "standard_pages.name.lessons": "Lessons",
  "standard_pages.name.partners": "Partner collections",
  "standard_pages.name.deed": "Deed of gift",
  "standard_pages.name.item": "Item",
  "standard_pages.name.collection": "Collection or finding aid",
  "standard_pages.name.entity": "Person, group or place",
  "standard_pages.name.not_found": "Page not found",
  "standard_pages.name.password": "Password",
  "standard_pages.name.restricted": "Restricted",
  "standard_pages.link": "A standard page",
  "standard_pages.which": "The standard page",
  "standard_pages.away_hidden": "This page is hidden, so the menu doesn't show it.",
  "standard_pages.away_draft": "This page isn't public yet, so the menu doesn't show it.",
  "menus.heading_only": "Only a heading for its drop-down (no link of its own)",
  "menus.heading_label": "Heading",
  "menus.indent": "Into the drop-down above",
  "menus.indent_label": "Into the drop-down above: {name}",
  "menus.outdent": "Out of the drop-down",
  "menus.outdent_label": "Out of the drop-down: {name}",
  "menus.remove": "Remove",
  "menus.remove_label": "Remove {name}",
  "menus.move_up": "Move up",
  "menus.move_down": "Move down",
  "menus.item_n": "Link {n}",
  "menus.drop_down_of": "The drop-down of {name}",
  "menus.sub_item": "{name} › {child}",
  "menus.add_sub": "Add a link to the drop-down of {name}",
  "menus.new_name": "Second menu",
  "menus.unnamed": "A menu with no name",
  "menus.name": "Menu name",
  "menus.secondary_help":
    "Works like the main menu, and shows where you put it: in the header, or on a page with the page builder's Menu element. On a phone, one in the header is inside the Menu button under its own name.",
  "menus.secondary_place": "Put it in the header",
  "menus.add_to": "Add a link to {name}",
  "menus.remove_menu": "Remove this menu",
  "menus.remove_menu_label": "Remove this menu: {name}",
  "menus.menu_removed": "{name} was removed. Save menus to keep the change.",
  "menus.add_menu": "Add a secondary menu",
  "menus.order_of": "Order of {name}",
  "admin.sitedesign.header.menu_named": "Menu: {name}",
  "admin.sitedesign.header.menu_gone": "A menu that was removed",
  "menus.order_help":
    "Drag an item by its handle before, after or onto another (into its drop-down), or press Enter on the handle and use the arrow keys. A drop-down holds links only, one level deep.",
  "menus.drag": "Move {name}",
  // Words from N7 (merged by train-M3-9).
  // Renewal reminders for policies, to staff (T-170c2b).
  "insurance.remind.title": "Remind staff to renew",
  "insurance.remind.lead":
    "Emails each member of staff who may read these policies one message listing them: insurer, number and end day only, never the cover or what is insured. A policy is reminded again only after 7 days.",
  "insurance.remind.note": "A note for the reminder (optional)",
  "insurance.remind.note_help": "Plain text: who is renewing it, say. Never an account number.",
  "insurance.remind.send":
    "{count, plural, one {Remind staff about # policy} other {Remind staff about # policies}}",
  "insurance.remind.sent":
    "{sent, plural, =0 {No one was emailed} one {# person emailed} other {# people emailed}} about {reminded, plural, =0 {no policies} one {# policy} other {# policies}}; {skipped, plural, =0 {none left out} other {# left out}}.",
  "insurance.remind.no_mail": "Not sent: Oculus has no email set up.",
  "insurance.remind.reminded": "Staff reminded {when}",
  // Item messages, in the admin (T-196b).
  "frame.nav.item_messages": "Item messages",
  "frame.nav.statistics": "Statistics",
  "itemmessages.title": "Item messages",
  "itemmessages.title_site": "Item messages: {site}",
  "itemmessages.lead":
    "What visitors sent from “Do you know more about this item? · Report a problem” on this site’s public pages. Their names and contact details are personal: they are shown only here, to the site’s managers and the people they choose. Nothing a visitor sends changes a record by itself.",
  "itemmessages.one_item": "Showing the messages about one item.",
  "itemmessages.every_item": "Show every item’s messages",
  "itemmessages.managers_only":
    "Only this site’s managers, system managers and the people the managers choose can read its item messages.",
  "itemmessages.which": "Which messages",
  "itemmessages.state.new": "New",
  "itemmessages.state.read": "Read",
  "itemmessages.state.answered": "Answered",
  "itemmessages.state.closed": "Closed",
  "itemmessages.state.all": "All",
  "itemmessages.mark.new": "Mark as new",
  "itemmessages.mark.read": "Mark as read",
  "itemmessages.mark.answered": "Mark as answered",
  "itemmessages.mark.closed": "Close",
  "itemmessages.kind.know_more": "Knows more about it",
  "itemmessages.kind.wrong": "Something is wrong",
  "itemmessages.kind.broken": "Broken image or link",
  "itemmessages.kind.harmful": "Harmful or offensive content",
  "itemmessages.kind.privacy": "Privacy or takedown request",
  "itemmessages.urgent": "Urgent",
  "itemmessages.about": "About",
  "itemmessages.untitled": "Untitled item",
  "itemmessages.on_public_site": "On the public site",
  "itemmessages.received": "Received {when}",
  "itemmessages.sender": "From",
  "itemmessages.email": "Email",
  "itemmessages.phone": "Phone",
  "itemmessages.message": "Message",
  "itemmessages.how_known": "How they know",
  "itemmessages.file": "Sent with it",
  "smart.hidden_kept": "{field} is hidden, and its value is kept for staff only:",
  "smart.hidden.filled": "it is asked only when {field} has a value.",
  "smart.hidden.empty": "it is asked only when {field} is empty.",
  "smart.hidden.equals": "it is asked only when {field} is {value}.",
  "smart.hidden.not_equals": "it is asked only when {field} isn't {value}.",
  "smart.hidden.one_of": "it is asked only when {field} is one of: {values}.",
  "smart.fills_itself": "Fills itself from other fields when the record is saved.",
  "smart.yes": "yes",
  "smart.show": "Show this field",
  "smart.show.always": "Always",
  "smart.show.when": "Only depending on {field}",
  "smart.show.help":
    "A field shown only sometimes is required only when shown. A value it already has is kept for staff when it is hidden.",
  "smart.test": "Show it when that field",
  "smart.test.filled": "has a value",
  "smart.test.empty": "is empty",
  "smart.test.equals": "is",
  "smart.test.not_equals": "isn't",
  "smart.test.one_of": "is one of",
  "smart.value": "Value",
  "smart.values": "Values, one per line",
  "smart.values.help": "The field is shown when the other field holds one of these exactly.",
  "smart.values.list_help": "Use the stored values of the list: {values}.",
  "smart.calc": "Fills itself",
  "smart.calc.none": "No, it is typed in",
  "smart.calc.help":
    "A field that fills itself is worked out from other fields each time the record is saved, never typed.",
  "smart.calc.sum": "The total of number fields",
  "smart.calc.years_between": "Whole years between two dates (an age)",
  "smart.calc.days_between": "Days between two dates",
  "smart.calc.join": "Other fields joined (a display title)",
  "smart.calc.from": "From the date in",
  "smart.calc.to": "To the date in",
  "smart.calc.fields": "Fields it reads",
  "smart.calc.separator": "Put between the parts",
  "smart.calc.separator_help": "Up to 10 characters. Left empty, a space.",
  "smart.no": "no",
  "itemmessages.file_download": "Download {name} ({size})",
  "itemmessages.file_size_kb": "{n} KB",
  "itemmessages.file_size_mb": "{n} MB",
  "itemmessages.file_scan_pending":
    "{name}: being scanned for viruses. Try again in a few minutes.",
  "itemmessages.file_quarantined": "{name}: a virus was found in it, so it is quarantined.",
  "itemmessages.file_scan_failed": "{name}: couldn't be scanned for viruses yet.",
  "itemmessages.note": "Note for staff",
  "itemmessages.save_note": "Save the note",
  "itemmessages.delete": "Delete",
  "itemmessages.delete_ask": "Delete this message and the sender’s details? This can’t be undone.",
  "itemmessages.delete_yes": "Yes, delete it",
  "itemmessages.none_new":
    "Nothing new. Messages arrive here when visitors send one from an item’s page.",
  "itemmessages.none": "None here.",
  "itemmessages.what": "messages",
  "itemmessages.marked": "Message from {name}: {state}.",
  "itemmessages.note_saved": "Message from {name}: note saved.",
  "itemmessages.deleted": "Message from {name} deleted.",
  "insights.nav.usage": "Usage",
  "insights.nav.visitors": "Visitors",
  "insights.nav.heatmaps": "Heatmaps",
  "insights.nav.settings": "Settings",
  "insights.visitors.title": "Visitors",
  "insights.visitors.lead":
    "Who visits the public site, where they come from and what they click. Everything here is counted and kept by Oculus itself.",
  "insights.off": "Visitors aren't being counted on this site.",
  "insights.turn_on": "Open the settings",
  "insights.last_days": "Last {days} days",
  "insights.no_before": "Nothing before to compare with",
  "insights.same": "Same as the days before",
  "insights.up": "Up {percent}% from the days before",
  "insights.down": "Down {percent}% from the days before",
  "insights.views": "Page views",
  "insights.returned": "Came back",
  "insights.returning": "Returning visitors: {count}",
  "insights.clicks": "Clicks",
  "insights.forms": "Forms sent",
  "insights.sent": "Sent",
  "insights.visits": "Visits",
  "insights.none": "No visits in these days.",
  "insights.pages": "Most viewed pages",
  "insights.links": "Most clicked",
  "insights.sources": "Where visits come from",
  "insights.direct": "Address typed, bookmark or app",
  "insights.devices": "Devices",
  "insights.campaigns": "Campaigns",
  "insights.name": "Name",
  "insights.kind.out": "Another site",
  "insights.kind.file": "File",
  "insights.kind.email": "Email address",
  "insights.kind.phone": "Phone number",
  "insights.kind.button": "Button",
  "insights.kind.page": "Page on this site",
  "insights.device.desktop": "Computer",
  "insights.device.tablet": "Tablet",
  "insights.device.phone": "Phone",
  "insights.by_day": "Visitors by day",
  "insights.day": "{day}: {visitors} visitors, {views} page views",
  "insights.day_table": "The same numbers as a table",
  "insights.foot":
    "A visitor is one browser, and days are in universal time. Not counted: people who said no, browsers that ask not to be tracked, search engines and other bots, and staff using the edit bar. The real numbers are somewhat higher.",
  "insights.heatmaps.lead":
    "Where people click on each public page, and how far down they read. Open a map to see the clicks drawn over the page. When a page's layout changes, a new map starts.",
  "insights.heatmaps.off": "Heatmaps are off, so no new clicks are added.",
  "insights.heatmaps.none": "No clicks yet. Maps appear once visitors click on the public pages.",
  "insights.heatmaps.page": "Page",
  "insights.heatmaps.open": "Open the map",
  "insights.heatmaps.open_one": "{page}: open the map for {device}",
  "insights.heatmaps.not_opened":
    "The map couldn't be opened. Allow new tabs for Oculus in your browser, then try again.",
  "insights.settings.title": "Visitors and Google Analytics",
  "insights.settings.saved": "Saved. Public pages follow within a minute.",
  "insights.settings.google_every": "Google Analytics for every site",
  "insights.settings.google_every_lead":
    "One measurement ID, set once, that counts all of this organization's public sites together.",
  "insights.settings.measurement_id": "Measurement ID",
  "insights.settings.measurement_help":
    "In Google Analytics: Admin, then Data streams, then your web stream. It starts with G-. Leave it empty to turn this off.",
  "insights.settings.save_every": "Save for every site",
  "insights.settings.google_every_none": "None is set. A system manager can add one.",
  "insights.settings.google_every_is": "In use: {id}. Only a system manager can change it.",
  "insights.settings.this_site": "This site",
  "insights.settings.google_own": "Additional Google Analytics ID for this site (optional)",
  "insights.settings.google_own_help":
    "Counts this site on its own as well. Both IDs work side by side.",
  "insights.settings.counting": "Count visitors and clicks in Oculus",
  "insights.settings.heatmaps": "Draw heatmaps",
  "insights.settings.notice": "How visitors are told",
  "insights.settings.notice_help":
    "Shown for Oculus's own counting and for Google Analytics alike. Their answer is kept for a year.",
  "insights.settings.notice_tell": "Tell them, and count unless they say no",
  "insights.settings.notice_ask": "Ask first, and count only if they accept",
  "insights.settings.words": "The notice's words (optional)",
  "insights.settings.words_help":
    "Leave it empty for Oculus's own words, in the visitor's language.",
  "insights.settings.keep": "Keep what Oculus counts for",
  "insights.settings.keep_days": "{days} days",
  "insights.settings.save": "Save for this site",
  "insights.settings.erase": "Delete everything counted",
  "insights.settings.erase_title": "Delete everything counted for this site?",
  "insights.settings.erase_yes": "Delete it",
  "insights.settings.erase_lead":
    "The visitors, clicks and heatmaps counted so far are deleted for good. The Usage page and Google Analytics keep theirs.",
  "insights.settings.erased": "Deleted.",
  "statistics.title": "Statistics",
  "statistics.lead":
    "How the public site is used: item pages viewed (collections included), other pages viewed (the home page, browse and your own pages), files downloaded, what people searched for and found nothing for, and the sites that sent them. Counted without tracking anyone: no cookies, no addresses kept, and known search engines and bots left out.",
  "statistics.not_yours": "There is no such site, or you don't manage it.",
  "statistics.span": "Which days",
  "statistics.from": "First day (YYYY-MM-DD)",
  "statistics.to": "Last day (YYYY-MM-DD)",
  "statistics.by": "Count by",
  "statistics.by_day": "Day",
  "statistics.by_month": "Month",
  "statistics.by_year": "Year",
  "statistics.show": "Show",
  "statistics.csv": "Download as CSV",
  "statistics.totals":
    "In all: {views} item page views, {downloads} downloads, {searches} searches, {empty} that found nothing.",
  "statistics.none": "Nothing was counted in these days.",
  "statistics.by_period": "By period",
  "statistics.col.period": "Period",
  "statistics.col.views": "Item page views",
  "statistics.col.downloads": "Downloads",
  "statistics.col.searches": "Searches",
  "statistics.col.empty": "Found nothing",
  "statistics.col.scans": "Label scans",
  "statistics.col.pages": "Other page views",
  "statistics.pages_total": "Other pages viewed: {pages}. All pages together: {all}.",
  "statistics.top_pages": "Most viewed pages",
  "statistics.home_page": "Home page",
  "statistics.browse_page": "Browse",
  "statistics.page": "{title} ({address})",
  "statistics.scans_total": "Label QR codes scanned: {scans}.",
  "statistics.top_scans": "Labels scanned most",
  "statistics.top_items": "Most viewed items",
  "statistics.top_downloads": "Most downloaded items",
  "statistics.top_searches": "Most searched for",
  "statistics.empty_searches": "Searches that found nothing",
  "statistics.referrers": "Sites that sent visitors",
  "statistics.deleted_item": "An item deleted since",
  "itemmessages.count":
    "{all, plural, one {# message from the public} other {# messages from the public}} ({unread} new).",
  "itemmessages.read_them": "Read them",
  "itemmessages.kind_filter": "Kind of message",
  "itemmessages.every_kind": "Every kind",
  "itemmessages.hide": "Take the item off the public sites",
  "itemmessages.hide_ask":
    "Unpublish this item now, while you look into the report? You can publish it again from its page.",
  "itemmessages.hide_yes": "Yes, unpublish it",
  "itemmessages.hide_reason": "Unpublished while staff look into a report from the public: {kind}.",
  "itemmessages.hidden": "The item is off the public sites. Its change log says why.",
  "itemmessages.not_published": "The item isn’t published, so nothing changed.",
  "itemmessages.tag_photos": "Tag people in its photos, with this message beside them",
  "itemmessages.contact.make": "Make a person record for the sender",
  "itemmessages.contact.prefilled":
    "From a message from the public: the sender’s name, {name}, is filled in when you start. Once the record is saved, copy their email or phone from the message’s card into its contact details.",
  "itemmessages.beside.title": "Message from {name}",
  "itemmessages.beside.tags_name_it":
    "Tags you add or change while it is open name this message in the tag’s change log (never public, never the sender).",
  "itemmessages.beside.back": "Back to this item’s messages",
  "itemmessages.beside.gone": "That message is no longer here, or isn’t about this item.",
  "itemmessages.alerts.title": "Email when messages arrive",
  "itemmessages.alerts.label": "Email this site’s managers when visitors send messages",
  "itemmessages.alerts.help":
    "Urgent reports go at once; others at most once an hour, so a burst sends one email. The email names the kinds of message and the items, never what was written or who sent it. It needs this server’s email to be set up.",
  "itemmessages.readers.title": "Who else reads these",
  "itemmessages.readers.lead":
    "Besides this site’s managers, the people chosen here can read these messages, mark them and write notes, while they have a role on this site. Only managers delete messages and choose readers.",
  "itemmessages.readers.none": "No one else is chosen.",
  "itemmessages.readers.choose": "Person with a role on this site",
  "itemmessages.readers.choose_placeholder": "Choose someone",
  "itemmessages.readers.add": "Let them read these",
  "itemmessages.readers.remove": "Stop {name} reading these",
  "itemmessages.readers.added": "{name} can read this site’s item messages now.",
  "itemmessages.readers.removed": "{name} no longer reads this site’s item messages.",
  // Words from N10 (merged by train-M3-9).
  // System settings › Sync conflicts (T-162d, D-492).
  "settings.tab.sync_conflicts": "Sync conflicts",
  "settings.list": "All settings",
  "settings.find": "Find a setting",
  "settings.none_found": "No setting has that name.",
  "settings.category.account": "Your account",
  "settings.category.this_site": "This site",
  "settings.category.all_sites": "All your sites",
  "settings.category.records": "Records",
  "settings.category.safekeeping": "Files and safekeeping",
  "home.needs": "What needs you today",
  "home.nothing_needed": "Nothing needs you right now.",
  "home.nothing_else": "Nothing else needs you right now.",
  "home.not_today": "Not today",
  "home.not_today_one": "Not today: {what}",
  "home.see_all": "See all {count}",
  "home.unfinished": "Finish what you started",
  "home.forms": "Unfinished forms",
  "home.drafts": "Records still in draft",
  "home.start": "Start something",
  "home.recent": "Changed last",
  "home.changed": "Changed {when}",
  "home.all_items": "All item records",
  "frame.nav.area.home": "Home",
  "find.label": "Search everything",
  "find.example": "Find an item, person, box or page",
  "find.pages": "Pages",
  "find.items": "Items",
  "find.names": "People, places and events",
  "find.public_pages": "Public site pages",
  "find.public_page": "Public page",
  "find.public_draft": "Public page, still a draft",
  "find.places": "Boxes and shelves",
  "find.waiting": "Searching…",
  "find.none": "Nothing found.",
  "find.failed": "The records couldn't be searched just now.",
  "find.count": "{count, plural, one {# result} other {# results}}",
  "find.all": "See every record with “{what}”",
  "settings.category.people": "People and access",
  "settings.category.system": "System",
  "printed_fonts.tab": "Fonts for printed forms",
  "printed_fonts.title": "Fonts for printed forms",
  "printed_fonts.lead":
    "Printed forms in Chinese, Japanese or Korean need fonts that are too large to come with Oculus. Download a language's font here when you need it: Oculus fetches it from the fonts' own project and keeps it only if it is exactly the expected file. Until then, a form in that language prints its letters as \"?\" and says so.",
  "printed_fonts.caption": "Fonts by language",
  "printed_fonts.column.language": "Language",
  "printed_fonts.column.state": "Installed",
  "printed_fonts.column.action": "Download",
  "printed_fonts.language.sc": "Chinese (Simplified)",
  "printed_fonts.language.tc": "Chinese (Traditional)",
  "printed_fonts.language.jp": "Japanese",
  "printed_fonts.language.kr": "Korean",
  "printed_fonts.installed": "Installed",
  "printed_fonts.not_installed": "Not installed",
  "printed_fonts.installed_bold": "Installed, with bold",
  "printed_fonts.download_bold": "Download bold {language} ({size} MB)",
  "printed_fonts.done_bold":
    "The bold {language} font is installed. Headings in {language} print in bold from now on.",
  "printed_fonts.download": "Download {language} ({size} MB)",
  "printed_fonts.downloading": "Downloading…",
  "printed_fonts.done": "The {language} font is installed. Printed forms use it from now on.",
  "printed_fonts.mismatch":
    "The file downloaded wasn't exactly the expected font, so it wasn't kept. Try again later.",
  "printed_fonts.unreachable":
    "The fonts' project couldn't be reached from this server. Try again later, or ask your host whether the server may make outside connections.",
  "printed_fonts.no_folder":
    "This server has no files folder (OCULUS_FILES_DIR), so there is nowhere to keep the fonts.",
  "printed_fonts.reauth": "Downloading a font needs your password again.",
  "printed_fonts.source": "Fonts: Noto Sans CJK, SIL Open Font License 1.1, from {source}",
  // System settings › Sync links (S-495).
  "settings.tab.sync_links": "Sync links",
  "sync.links.title": "Sync links",
  "sync.links.lead":
    "A sync keeps a set of records the same here and in another Oculus install. Each install makes a key for its own set and gives it to the other; a link here uses the other install's key, and runs in the background.",
  "sync.links.load_failed": "This couldn't be loaded. {problem}",
  "sync.links.reauth": "To change sync keys and links",
  "sync.links.no_secret_key":
    "This server has no secret key (OCULUS_SECRET_KEY), so it can't keep the other install's key safely. Set one first.",
  "sync.links.changed_meanwhile":
    "The link changed meanwhile (a run, or someone else). It is shown as it is now: try again.",
  "sync.links.links": "Links to other installs",
  "sync.links.no_hosts":
    "No sync can run yet: this server's settings list no other install. Whoever runs the server adds the other install's host to OCULUS_SYNC_HOSTS.",
  "sync.links.hosts": "This server may sync with: {hosts}.",
  "sync.links.host_unlisted":
    "This link can't run: its host isn't listed in the server's OCULUS_SYNC_HOSTS setting.",
  "sync.links.new_host_unlisted":
    "This host isn't listed in the server's OCULUS_SYNC_HOSTS setting. You can make the link now, but it won't run until it is listed.",
  "sync.links.none": "No links yet.",
  "sync.links.caption": "Links to other installs, by name",
  "sync.links.column.install": "Other install",
  "sync.links.column.what": "What it copies",
  "sync.links.column.last_run": "Last run (UTC)",
  "sync.links.column.state": "State",
  "sync.links.column.actions": "Actions",
  "sync.links.its_key": "Its key ends in …{hint}",
  "sync.links.through_key": "The set {set}, through the key {key}",
  "sync.links.direction": "Which way",
  "sync.links.direction.both": "Both ways",
  "sync.links.direction.pull": "Only from the other install to here",
  "sync.links.direction.push": "Only from here to the other install",
  "sync.links.interval": "How often",
  "sync.links.every_minutes": "Every {count} minutes",
  "sync.links.every_hours": "{count, plural, one {Every hour} other {Every # hours}}",
  "sync.links.every_days": "{count, plural, one {Every day} other {Every # days}}",
  "sync.links.never_run": "It hasn't run yet.",
  "sync.links.run_done":
    "{time}: finished. Brought here: {pulled}. Sent: {pushed}. Changed on both: {conflicts}. Failed: {failed}.",
  "sync.links.run_more":
    "{time}: did one batch, and goes on at the next run. Brought here: {pulled}. Sent: {pushed}. Changed on both: {conflicts}. Failed: {failed}.",
  "sync.links.run_reviewing": "Waiting for review: {count}.",
  "sync.links.run_stopped": "{time}: stopped. {reason}",
  "sync.links.stopped.format_differs":
    "The two installs run versions of Oculus that can't sync with each other. Update the older one.",
  "sync.links.stopped.host_not_allowed":
    "The other install's host isn't listed in the server's OCULUS_SYNC_HOSTS setting.",
  "sync.links.stopped.key_unreadable":
    "The other install's key can't be opened with this server's secret key. Remove the link and make it again.",
  "sync.links.stopped.local_key_not_permitted":
    "The person who made the link may no longer sync its set, or the set is gone.",
  "sync.links.stopped.local_key_revoked":
    "The key it uses here is revoked. Remove the link and make it again with another key.",
  "sync.links.stopped.no_secret_key": "This server has no secret key (OCULUS_SECRET_KEY).",
  "sync.links.stopped.not_public": "The other install's address isn't a public one.",
  "sync.links.stopped.remote_key_refused":
    "The other install refused its key. It may be revoked there: ask for a new one.",
  "sync.links.stopped.timeout": "The other install took too long to answer.",
  "sync.links.stopped.too_many_records": "The set holds more records than a sync can carry.",
  "sync.links.stopped.unreachable": "The other install couldn't be reached.",
  "sync.links.stopped.other": "The reason given: {code}.",
  "sync.links.see_conflicts":
    "{count, plural, one {# record needs your choice} other {# records need your choice}}",
  "sync.links.on": "On. Next run after {time} UTC.",
  "sync.links.off": "Off",
  "sync.links.turn_on": "Turn on {name}",
  "sync.links.turn_off": "Turn off {name}",
  "sync.links.turned_on": "{name} is on.",
  "sync.links.turned_off": "{name} is off. Nothing is copied until it is turned on.",
  "sync.links.run_now": "Run {name} now",
  "sync.links.run_asked":
    "{name} runs next time the server's background job does, usually within a few minutes.",
  "sync.links.change": "Change {name}",
  "sync.links.save_change": "Save the change",
  "sync.links.changed": "{name} is changed.",
  "sync.links.remove": "Remove {name}",
  "sync.links.removed": "{name} is removed.",
  "sync.links.new_link": "Make a link",
  "sync.links.key_first":
    "Make a sync key of your own below first: a link copies the records of that key's set.",
  "sync.links.name": "Name of the other install",
  "sync.links.url": "Its address",
  "sync.links.url_help": "Where Oculus is there, starting https://",
  "sync.links.remote_key": "The key it gave you",
  "sync.links.remote_key_help":
    "Made on the other install, on this same screen. It starts os_ and is kept sealed here: nobody can read it again.",
  "sync.links.local_key": "Your key and set here",
  "sync.links.local_key_help": "Only the records in this set are copied.",
  "sync.links.key_option": "{key} ({set})",
  "sync.links.set_gone": "a set that isn't listed for you",
  "sync.links.choose": "Choose one",
  "sync.links.as_you":
    "The link copies the set's records to and from the other install as you, for as long as you are a system manager here.",
  "sync.links.make_link": "Make the link",
  "sync.links.made": "The link to {name} is made and on.",
  "sync.links.keys": "Keys for other installs",
  "sync.links.keys_lead":
    "A key lets one other install read and change the records of one of your saved sets, as you. Give it only to the person who runs that install.",
  "sync.links.no_keys": "No keys yet.",
  "sync.links.keys_caption": "Sync keys, newest first",
  "sync.links.column.key_for": "For",
  "sync.links.column.set": "Set of records",
  "sync.links.column.ends_in": "Ends in",
  "sync.links.column.made": "Made",
  "sync.links.revoke": "Revoke the key for {name}",
  "sync.links.revoked_on": "Revoked {date}",
  "sync.links.key_revoked": "The key for {name} is revoked.",
  "sync.links.new_key": "Make a key",
  "sync.links.set_first":
    "Save a set of records on the Sets page first: a key is for one of your own sets.",
  "sync.links.key_name": "Which install it is for",
  "sync.links.key_set": "Your set of records",
  "sync.links.key_set_help": "The other install can read and change only these records.",
  "sync.links.make_key": "Make the key",
  "sync.links.secret": "The new key, shown this once. Copy it now and send it safely:",
  "sync.links.secret_done": "I have copied it",
  "sync.links.confirm.revoke_title": "Revoke this key?",
  "sync.links.confirm.revoke":
    "The install that uses the key for {name} can no longer read or change the set here. This can't be undone; you can make another key.",
  "sync.links.confirm.revoke_used": "These links here use it too, and will stop: {links}.",
  "sync.links.confirm.revoke_yes": "Revoke it",
  "sync.links.confirm.remove_title": "Remove this link?",
  "sync.links.confirm.remove":
    "Nothing more is copied to or from {name}, and the other install's key is forgotten here. Records already copied stay on both installs.",
  "sync.links.confirm.remove_yes": "Remove it",
  "sync.conflicts.title": "Sync conflicts",
  "sync.conflicts.lead":
    "When a record in a synced set was changed both here and on the other install since they last agreed, the sync copies neither over the other and holds it here. Compare the two versions and choose which to keep: the link's next run copies it over the other one, as long as neither has changed again since you compared them.",
  "sync.conflicts.loading": "Loading…",
  "sync.conflicts.loading_versions": "Reading both versions…",
  "sync.conflicts.load_failed": "This couldn't be loaded. {problem}",
  "sync.conflicts.no_links": "This organization has no sync links, so there is nothing to compare.",
  "sync.conflicts.link": "Sync link",
  "sync.conflicts.link_option": "{name} ({count} held)",
  "sync.conflicts.held": "Records changed here and on {other}",
  "sync.conflicts.none": "Nothing is held: no record was changed on both installs.",
  "sync.conflicts.caption": "Records changed both here and on {other} since they last agreed",
  "sync.conflicts.column.record": "Record",
  "sync.conflicts.column.found": "Found (UTC)",
  "sync.conflicts.column.state": "State",
  "sync.conflicts.column.actions": "Actions",
  "sync.conflicts.column.field": "Field",
  "sync.conflicts.column.failures": "Failed runs",
  "sync.conflicts.column.reason": "Last reason",
  "sync.conflicts.no_title": "Record {id} (not here now)",
  "sync.conflicts.needs_choice": "Needs your choice",
  "sync.conflicts.waiting_here": "Keeping this install's version: sent at the next run",
  "sync.conflicts.waiting_there": "Keeping {other}'s version: brought here at the next run",
  "sync.conflicts.compare": "Compare the versions of {record}",
  "sync.conflicts.compare_heading": "The two versions of {record}",
  "sync.conflicts.this_install": "This install",
  "sync.conflicts.differences": "The fields that differ",
  "sync.conflicts.empty_value": "(empty)",
  "sync.conflicts.unavailable":
    "{who}'s version can't be read now ({reason}). You can still choose, but compare first if you can.",
  "sync.conflicts.unreadable": "{who}'s version can't be read whole.",
  "sync.conflicts.deleted": "The record was deleted on {who}.",
  "sync.conflicts.changed_there":
    "The record changed again on {other} since the run found it. A choice made now is dropped at the next run, which shows the conflict again with the new version.",
  "sync.conflicts.keep_here": "Keep this install's version",
  "sync.conflicts.keep_there": "Keep {other}'s version",
  "sync.conflicts.one_way_pull":
    "This link only pulls from {other}, so this install's version can't be sent there.",
  "sync.conflicts.one_way_push":
    "This link only pushes to {other}, so its version can't be brought here.",
  "sync.conflicts.confirm.title": "Keep this version?",
  "sync.conflicts.confirm.here":
    "At the link's next run, this install's version replaces the one on {other}. The version there stays in its history.",
  "sync.conflicts.confirm.there":
    "At the link's next run, {other}'s version replaces the one here. This install's version stays in the record's history.",
  "sync.conflicts.confirm.yes": "Keep it",
  "sync.conflicts.kept_here": "Chosen. This install's version goes to {other} at the next run.",
  "sync.conflicts.kept_there": "Chosen. {other}'s version comes here at the next run.",
  "sync.conflicts.column.since": "Waiting since (UTC)",
  "sync.conflicts.rejected_here":
    "{other}'s version was rejected in review here: needs your choice",
  "sync.conflicts.rejected_there":
    "This install's version was rejected in review on {other}: needs your choice",
  "sync.conflicts.why_not_there":
    "{other}'s version was rejected in review here, so it can't be kept from this screen. To take some of it, edit the record here.",
  "sync.conflicts.why_not_here":
    "This install's version was rejected in review on {other}, so it can't be sent again. Change the record here, or keep {other}'s version.",
  "sync.conflicts.reviews": "Copies waiting for review",
  "sync.conflicts.no_reviews": "No copy is waiting for review.",
  "sync.conflicts.reviews_caption":
    "Copies of published records held for approval, since the install that receives them reviews such changes",
  "sync.conflicts.review_here":
    "In this install's review queue. It is saved here once someone approves it.",
  "sync.conflicts.review_there":
    "In {other}'s review queue. It is saved there once someone approves it.",
  "sync.conflicts.review_busy":
    "Another change of this record waits for review first. The copy is offered again after that.",
  "sync.conflicts.failing": "Copies that keep failing",
  "sync.conflicts.no_failures": "No copy is failing.",
  "sync.conflicts.failing_caption": "Records whose copy to or from {other} failed",
  "sync.conflicts.failures_excluded": "{count}, left out until tried again",
  "sync.conflicts.retry": "Try {record} again",
  "sync.conflicts.retried": "{record} will be tried again at the next run.",
  // Words from N12 (merged by train-M3-9).
  "frame.nav.transcriptions": "Transcriptions",
  "transcribe.panel.title": "Volunteer transcription",
  "transcribe.panel.open":
    "Open for transcription: {done} pages done, {waiting} waiting for review.",
  "transcribe.panel.closed": "Not open for transcription.",
  "transcribe.panel.columns": "Columns for rows, one per line (leave empty for free text)",
  "transcribe.panel.do_open": "Open for transcription",
  "transcribe.panel.save_columns": "Save the columns",
  "transcribe.panel.do_close": "Close",
  "transcribe.queue.title": "Transcriptions",
  "transcribe.queue.lead":
    "Pages volunteers typed up. Approving one makes its text the page's text.",
  "transcribe.queue.not_yours":
    "Only those who may publish on this site review its transcriptions.",
  "transcribe.queue.none": "None here.",
  "transcribe.queue.which": "Which transcriptions",
  "transcribe.state.pending": "Waiting",
  "transcribe.state.approved": "Approved",
  "transcribe.state.rejected": "Rejected",
  "transcribe.card.page": "{title}, page {page}",
  "transcribe.card.from": "From {name}, {when}",
  "transcribe.card.note": "Note (optional)",
  "transcribe.card.public": "Show the text on the public site",
  "transcribe.card.approve": "Approve",
  "transcribe.card.reject": "Reject",
  "transcribe.card.approved": "Approved: the page's text is saved.",
  "transcribe.card.rejected": "Rejected.",
  "transcribe.card.image": "The page",
  "transcribe.card.current": "Its text now",
  "transcribe.card.no_text": "This page has no text yet.",
  "transcribe.card.sent": "What the volunteer sent",
  "transcribe.card.open_file": "Open {name} to see page {page}",
  "transcribe.credits.title": "Credited volunteers",
  "transcribe.credits.none": "No credited volunteer yet.",
  "transcribe.credits.one": "{name}: {pages} pages",
  "transcribe.erase.title": "Erase a volunteer's email address",
  "transcribe.erase.lead":
    "When a volunteer asks, their address is taken from every page they sent to this site. Their text, their name and their credit stay. Only the site's managers can do this.",
  "transcribe.erase.email": "The volunteer's email address",
  "transcribe.erase.start": "Erase this address",
  "transcribe.erase.are_you_sure":
    "Erase {email} from every page sent to this site? This can't be undone.",
  "transcribe.erase.confirm": "Yes, erase it",
  "transcribe.erase.cancel": "Cancel",
  "transcribe.erase.done":
    "{count, plural, =0 {No page sent here had that address.} one {Erased from # page.} other {Erased from # pages.}}",
  "transcribe.erase.not_permitted": "Only the site's managers can erase a volunteer's address.",
  // A record's community records (T-174, D-661).
  "voices.title": "Community records",
  "voices.help":
    "Other people's descriptions of this item: a community's, a family's or a person's, in their own words. The public page shows each one beside yours, credited to them and never mixed in, once it has been reviewed.",
  "voices.none": "None yet.",
  "voices.voice.community": "A community",
  "voices.voice.family": "A family",
  "voices.voice.person": "A person",
  "voices.by.community": "From the community: {who}",
  "voices.by.family": "From the family: {who}",
  "voices.by.person": "From {who}",
  "voices.author": "written by {who}",
  "voices.sent": "sent through an invitation",
  "voices.dates": "Dates: {dates}",
  "voices.names": "Names: {names}",
  "voices.staff_note": "For staff only: {note}",
  "voices.contact": "Contact, for staff only: {email}",
  "voices.under": "Under the cultural protocol “{name}” ({access}).",
  "voices.not_shown":
    "Published, but its cultural protocol keeps it from the public now. Only signed-in members the protocol allows see it, in its time of year; nothing tells anyone else it is here.",
  "voices.protocol": "Cultural protocol for “{title}”",
  "voices.protocol.none": "None: anyone may see it once published",
  "voices.field.voice": "Whose description it is",
  "voices.field.credit": "Credited to",
  "voices.field.credit.help": "The community, family or person, as it should appear on the site.",
  "voices.field.author": "Written by",
  "voices.field.title": "Their title for it",
  "voices.field.description": "Their description",
  "voices.field.dates": "Dates",
  "voices.field.dates.help": "In their own words.",
  "voices.field.names": "Names",
  "voices.field.names.help": "People, places or things it names, one on each line.",
  "voices.field.language": "Language",
  "voices.field.language.help": "Its short code, such as en, es or haw.",
  "voices.field.staff_note": "Note for staff",
  "voices.field.staff_note.help":
    "Never public. Say who may see it and what was agreed with whoever gave it.",
  "voices.field.contact_email": "Contact email address",
  "voices.field.contact_email.help": "Never public.",
  "voices.form.new": "Write one down",
  "voices.form.change": "Change this community record",
  "voices.form.published":
    "This one is published. Changing its words takes it off the public site until it is reviewed again.",
  "voices.submit": "Send for review",
  "voices.submit.of": "Send “{title}” for review",
  "voices.publish": "Publish",
  "voices.publish.of": "Publish “{title}”",
  "voices.return": "Send back",
  "voices.return.of": "Send “{title}” back",
  "voices.return.note": "Why it goes back (kept in its history)",
  "voices.withdraw": "Withdraw",
  "voices.withdraw.of": "Withdraw “{title}”",
  "voices.change": "Change",
  "voices.change.of": "Change “{title}”",
  "voices.remove": "Remove",
  "voices.remove.of": "Remove “{title}”",
  "voices.remove.ask": "Remove “{title}”?",
  "voices.remove.help": "It can't be put back from here.",
  "voices.done.save": "Saved “{title}”.",
  "voices.done.submit": "“{title}” is waiting for review.",
  "voices.done.publish": "Published “{title}”. The public site follows at once.",
  "voices.done.return": "Sent “{title}” back.",
  "voices.done.withdraw": "Withdrew “{title}”. It is off the public site.",
  "voices.done.remove": "Removed “{title}”.",
  "voices.done.protocol": "Saved for “{title}”. The public site follows at once.",
  "voices.invite.title": "Invite someone to write theirs",
  "voices.invite.help":
    "This makes a link that works once, for 30 days. Whoever opens it writes their own description, and it waits here for review.",
  "voices.invite.invited": "Who you are inviting",
  "voices.invite.message": "Your message to them",
  "voices.invite.email": "Email the link to",
  "voices.invite.email.help": "Leave it empty to copy the link and send it yourself.",
  "voices.invite.make": "Make the link",
  "voices.invite.made": "A link for {who}. Copy it now: it is shown only this once.",
  "voices.invite.emailed": "The link was emailed to {who}. This is it, shown only this once.",
  "voices.invite.open": "Open invitations",
  "voices.invite.until": "{who}, until {when}.",
  "voices.invite.ran_out": "{who}: ran out on {when}.",
  "voices.invite.withdraw": "Withdraw the link",
  "voices.invite.withdraw.of": "Withdraw the link for {who}",
  "voices.invite.withdrawn": "The link for {who} no longer opens.",
  "voices.problem.changed":
    "Someone changed this meanwhile, so nothing was saved. Reload the page and look at it again.",
  "voices.problem.publisher_only": "Only someone who may publish this record can do that.",
  "voices.problem.mail_not_set_up":
    "Email isn't set up for Oculus, so no link was made. Leave the address empty, then copy the link and send it yourself.",
  "voices.problem.site_not_public":
    "This site has no public address here yet, so the link can't be emailed.",
  "voices.problem.mail_failed":
    "The email couldn't be handed to the mail server, so the link was withdrawn. Try again in a moment.",
  "voices.waiting.title": "Community records waiting for review",
  "voices.waiting.help":
    "Other people's descriptions of your records. Open the record's Community tab to read and publish each one.",
  "voices.waiting.sent": "“{title}”, sent by {who}, {when}",
  "voices.waiting.written": "“{title}”, from {who}, {when}",
  "voices.from_message": "Start a community record from this",
  "voices.from_message.note": "From a message sent on the public site, {when}.",
  "voices.from_message.done":
    "A draft community record is on {record}, credited to {name}. Read it there before sending it for review.",
  "audit.personnel.marked": "Added {name} to the people on {site}",
  "audit.personnel.changed": "Changed the public profile of {name} on {site}",
  "audit.personnel.listed": "Showed {name} among the people on {site}",
  "audit.personnel.unlisted": "Hid {name} from the people on {site}",
  "audit.personnel.unmarked": "Took {name} off the people on {site}",
  "audit.personnel.groups": "Changed the groups of people on {site}",
  "audit.personnel.order": "Changed the order of the people on {site}",
  "site_people.title": "People on the site",
  "site_people.lead":
    "The archivists, volunteers, staff and board members your public site names. Adding someone here gives them no access to Oculus, and someone with no account can be added too.",
  "site_people.none": "Nobody is listed yet.",
  "site_people.add": "Add a person",
  "site_people.change": "Change {name}",
  "site_people.change_short": "Change",
  "site_people.save": "Save the profile",
  "site_people.saved": "Saved {name}.",
  "site_people.group": "Group",
  "site_people.linked": "Linked to {name}’s account, so they can change it themselves",
  "site_people.listed": "Show this person on the public site",
  "site_people.is_listed": "On the public site.",
  "site_people.not_listed": "Hidden from the public.",
  "site_people.showing": "Showing: {fields}.",
  "site_people.show": "Show on the public site",
  "site_people.show_field": "Show on the public site: {field}",
  "site_people.field.name": "Name",
  "site_people.field.title": "Title or position",
  "site_people.field.photo": "Photo",
  "site_people.field.biography": "Short biography",
  "site_people.field.expertise": "Areas of work or expertise",
  "site_people.field.since": "First year of service",
  "site_people.field.until": "Last year of service",
  "site_people.field.years": "Years of service",
  "site_people.field.email": "Public email address",
  "site_people.field.phone": "Public phone number",
  "site_people.field.website": "Website",
  "site_people.name_help":
    "Shown with the group whenever the person is on the public site. Everything below shows only when you tick it.",
  "site_people.photo_help":
    "One of the site’s own images, with its description. Add new ones under Design, on the Media tab.",
  "site_people.no_photo": "No photo",
  "site_people.photo_by_manager": "A site manager can add your photo.",
  "site_people.photo_there": "A site manager added your photo.",
  "site_people.biography_help": "Leave an empty line between paragraphs.",
  "site_people.expertise_help": "One on each line.",
  "site_people.until_help": "Leave it empty while they still serve.",
  "site_people.contact_help":
    "Contact details for the public. The address someone signs in with is never used unless you type it here and tick it.",
  "site_people.up": "Move {name} up",
  "site_people.down": "Move {name} down",
  "site_people.ordered": "The order is saved.",
  "site_people.remove": "Remove {name}",
  "site_people.remove_title": "Remove {name} from the site’s people?",
  "site_people.remove_help":
    "Their profile is deleted and leaves the public site at once. Their account, if they have one, stays as it is. To keep the profile, hide it instead.",
  "site_people.remove_confirm": "Remove the profile",
  "site_people.removed": "Removed {name}.",
  "site_people.groups": "Groups",
  "site_people.groups_help":
    "The headings people are listed under, in this order. A group with people in it can be renamed but not removed.",
  "site_people.group_n": "Group {n, number}",
  "site_people.group_name": "Name for one person",
  "site_people.group_plural": "Heading for the group",
  "site_people.add_group": "Add a group",
  "site_people.remove_group": "Remove {name}",
  "site_people.save_groups": "Save the groups",
  "site_people.groups_saved": "The groups are saved.",
  "site_people.on_person.title": "On the public site",
  "site_people.on_person.help":
    "Mark this person as an archivist, volunteer or other group to list them on the public site. Only their name is used; it gives them no access.",
  "site_people.on_person.site": "Which site",
  "site_people.on_person.as": "List them as",
  "site_people.on_person.choose": "Choose a group",
  "site_people.on_person.mark": "Add to the site’s people",
  "site_people.on_person.marked": "Listed on the public site as {group}.",
  "site_people.on_person.marked_hidden": "Has a profile as {group}, hidden from the public.",
  "site_people.on_person.open": "Open the site’s people",
  "my_profile.title": "My public profile",
  "my_profile.lead":
    "What the public site says about you. Your name and group show while you are listed; everything else shows only when you tick it.",
  "my_profile.none": "No site lists you. A site manager can add you.",
  "my_profile.group": "Listed as {group}.",
  "my_profile.hidden": "Hidden from the public. A site manager can show it again.",
  "my_profile.saved": "Saved.",
  "pages.block.personnel": "People",
  "pages.personnel.group": "Which group (optional)",
  "pages.personnel.group_help":
    "A group’s name, such as Archivists. Leave it empty for everyone, by group.",
  "pages.personnel.help": "The people you list under People on the site, as cards.",
  "audit.community_record.made": "Wrote down a community record by {who} on {record}",
  "audit.community_record.received": "{who} sent a community record for {record}",
  "audit.community_record.changed": "Changed the community record by {who} on {record}",
  "audit.community_record.submitted": "Sent the community record by {who} on {record} for review",
  "audit.community_record.published": "Published the community record by {who} on {record}",
  "audit.community_record.returned": "Sent back the community record by {who} on {record}",
  "audit.community_record.withdrawn": "Withdrew the community record by {who} on {record}",
  "audit.community_record.protocol_set":
    "Put the community record by {who} on {record} under a cultural protocol",
  "audit.community_record.protocol_cleared":
    "Took the community record by {who} on {record} off its cultural protocol",
  "audit.community_record.removed": "Removed the community record by {who} from {record}",
  "audit.community_record.restored": "Put back the community record by {who} on {record}",
  "audit.community_record.invited": "Invited {who} to describe {record}",
  "audit.community_record.invitation_withdrawn": "Withdrew the invitation to {who} for {record}",
  "labels.record.title": "TK and BC Labels",
  "labels.record.help":
    "Local Contexts Labels a community applied to this record, and Notices placed while it hasn't yet. They inform; they hide nothing (a cultural protocol does).",
  "labels.record.none": "No Labels or Notices.",
  "labels.record.kind": "Label or Notice",
  "labels.record.community": "Community",
  "labels.record.wording": "The community's wording (optional)",
  "labels.record.language": "Its language, such as en (optional)",
  "labels.record.add": "Add",
  "labels.record.remove": "Remove {name}",
  "labels.record.saved": "Saved.",
  // Fetching a Local Contexts Hub project's Labels (T-173c, D-601).
  "labels.hub.project": "Local Contexts Hub project ID",
  "labels.hub.fetch": "Fetch from the Hub",
  "labels.hub.found":
    "{count} Labels and Notices in “{title}”. Using them replaces this project's Labels on the record.",
  "labels.hub.use": "Use these",
  "labels.hub.not_found": "The Hub has no project with that ID, or the project is private there.",
  "labels.hub.refused":
    "The Hub didn't accept this server's key for that project. Tell a system manager.",
  "labels.hub.unavailable":
    "The Local Contexts Hub can't be reached just now. Try again later, or enter the Labels by hand.",
  "labels.hub.unmatched": "Not recognized, add by hand if needed: {names}",
  "labels.hub.off":
    "Fetching from the Local Contexts Hub isn't set up on this server: enter Labels by hand.",
  "inventory.title": "Inventory checks",
  "inventory.lead":
    "Check what is really on the shelves at {site}: list what storage says is there, mark each item found, found somewhere else or missing, and keep the result.",
  "inventory.start": "Start an inventory",
  "inventory.name": "Name (for example, Archive room, December)",
  "inventory.what": "What to check",
  "inventory.what_place": "A place: a room, shelf or box, with everything in it",
  "inventory.what_site": "Everything at this site that has a place",
  "inventory.what_set": "A saved set of records",
  "inventory.which_place": "Which place",
  "inventory.which_set": "Which set",
  "inventory.start_button": "Start the inventory",
  "inventory.past": "Inventories",
  "inventory.none": "No inventories yet.",
  "inventory.col_name": "Name",
  "inventory.col_state": "State",
  "inventory.col_found": "Found in place",
  "inventory.col_elsewhere": "Found elsewhere",
  "inventory.col_missing": "Missing",
  "inventory.col_waiting": "Not checked yet",
  "inventory.state_open": "Open",
  "inventory.state_finished": "Finished",
  "inventory.flagged": "Flagged missing",
  "inventory.flagged_none": "Nothing is flagged missing.",
  "inventory.flagged_line": "missing in {inventory} on {day}; recorded in {place}",
  "inventory.no_place": "no place recorded",
  "inventory.deleted_record": "A record that has been deleted",
  "inventory.download_csv": "Download the report (CSV)",
  "inventory.print": "Print the report",
  "inventory.csv_title": "Title",
  "inventory.csv_record": "Record ID",
  "inventory.csv_outcome": "Found",
  "inventory.csv_expected": "Where it should be",
  "inventory.csv_found": "Where it was found",
  "inventory.csv_note": "Note",
  "inventory.csv_written": "Place written down",
  "inventory.csv_yes": "Yes",
  "inventory.missing_flag": "Missing since {day}, found missing by the inventory check",
  "inventory.missing_flag_place": "It should be in {place}.",
  "inventory.missing_flag_until":
    "It stays marked missing until a move or a later inventory finds it.",
  "inventory.missing_pill": "Missing since {day}",
  "inventory.back": "All inventories",
  "inventory.open_lead": "Started {day}. Mark each item as you find it.",
  "inventory.finished_lead": "Finished {day}. This is the report; it can't be changed.",
  "inventory.of_place": "Place checked: {place}.",
  "inventory.counts":
    "Found in place: {found}. Found elsewhere: {elsewhere}. Missing: {missing}. Not checked yet: {waiting}.",
  "inventory.skipped":
    "Records left off because they belong to another site, are away from the organization, or can't be seen: {count}.",
  "inventory.mark_found": "Mark items found",
  "inventory.place_first": "Choose the place you are standing in first, or scan its barcode.",
  "inventory.said_found": "Found in place: {what}.",
  "inventory.said_elsewhere": "Found: {what}. Storage has it in {expected}.",
  "inventory.said_place": "You are at {place}.",
  "inventory.camera_start": "Scan with the camera",
  "inventory.camera_stop": "Stop the camera",
  "inventory.camera_picture": "What the camera sees",
  "inventory.camera_help":
    "Hold a barcode or QR code in front of the camera. Scan a place to say where you are, then each item in it.",
  "inventory.camera_refused":
    "The camera can't be used: allow it for this site in the browser's settings, or type the number.",
  "inventory.camera_none":
    "This browser can't read barcodes with the camera (Chrome on an Android phone can). Type the number, or use a scanner.",
  "inventory.where_are_you": "The place you are standing in",
  "inventory.scan_form": "Scan an item",
  "inventory.scan_label":
    "Scan or type an ID number or title (or scan a place's barcode to change where you are)",
  "inventory.scan_button": "Found here",
  "inventory.choices": "Matching records",
  "inventory.nothing_found": "Nothing at this site matches {code}.",
  "inventory.outcome_pending": "Not checked yet",
  "inventory.outcome_in_place": "Found in place",
  "inventory.outcome_elsewhere": "Found somewhere else",
  "inventory.outcome_missing": "Missing",
  "inventory.line_expected": "recorded in {expected}",
  "inventory.line_elsewhere": "recorded in {expected}, found in {found}",
  "inventory.written_down": "The new place has been written down.",
  "inventory.mark_missing": "Mark {what} missing",
  "inventory.undo": "Take back the mark on {what}",
  "inventory.finish": "Finish the inventory",
  "inventory.finish_help":
    "Finishing marks everything not found as missing and keeps the inventory, with its day and who did it, as it is.",
  "inventory.apply_moves": "Write down where items were found elsewhere, as storage moves",
  "inventory.finish_button": "Finish",
  "inventory.finish_confirm_title": "Finish this inventory?",
  "inventory.finish_confirm_text":
    "{waiting} items not checked will be marked missing, and {elsewhere} found elsewhere will be reported. It can't be reopened.",
  "inventory.finish_confirm": "Finish the inventory",
  // Preservation settings (S-597, D-784).
  "preservation_settings.tab": "Preservation settings",
  "preservation_settings.title": "Preservation settings",
  "preservation_settings.lead":
    "How Oculus looks after your stored files, on one page. The schedule is for the whole server: every organization on it shares the background job.",
  "preservation_settings.not_permitted": "Only system managers can see preservation settings.",
  "preservation_settings.unreadable": "Preservation settings couldn't be read: {problem}",
  "preservation_settings.schedule_title": "Schedule",
  "preservation_settings.days": "Check every stored file again within this many days",
  "preservation_settings.days_help":
    "From 30 to 365; 90 is usual. Fewer days means more reading each day. If files become late for their check, choose more days.",
  "preservation_settings.days_wrong": "Enter a whole number of days from 30 to 365.",
  "preservation_settings.backfill":
    "Working through files still to do: their formats, technical details and preservation copies",
  "preservation_settings.copies":
    "Sending copies to the second storage location and off-site storage",
  "preservation_settings.pace.slow": "Slow: easiest on the server",
  "preservation_settings.pace.normal": "Normal",
  "preservation_settings.pace.fast": "Fast: about twice the time each run",
  "preservation_settings.pace_help":
    "The background job works for a few seconds every five minutes. Choose slow if the site feels slow while it runs, fast while you bring in many files.",
  "preservation_settings.saved": "Saved. The next run of the background job follows it.",
  "preservation_settings.conflict":
    "Someone else saved these settings meanwhile. This is what is saved now; change it again if you need to.",
  "preservation_settings.jobs_title": "The background job",
  "preservation_settings.jobs_running":
    "This server stays running and does this work by itself. Your host needs no cron lines.",
  "preservation_settings.jobs_lead":
    "Nothing on this page happens unless your host runs these lines. On SiteGround, add each in Site Tools › Devs › Cron Jobs, exactly as written.",
  "preservation_settings.job.jobs": "Oculus's background job",
  "preservation_settings.job.updates": "Updates from GitHub",
  "preservation_settings.job_state":
    "{state, select, ok {Running. It last started {when}.} late {{known, select, yes {It has stopped: it last started {when}. Check that the line is still there.} other {It has stopped. Check that the line is still there.}}} failed {It runs, but its last run failed ({when}). See Problems.} never {It has never run. Add the line below.} other {Oculus couldn't tell when it last ran.}}",
  "preservation_settings.every":
    "{count, plural, one {Run it every minute:} other {Run it every # minutes:}}",
  "preservation_settings.copy": "Copy",
  "preservation_settings.copy_label": "Copy the line: {name}",
  "preservation_settings.copied": "Copied.",
  "preservation_settings.copy_failed": "It couldn't be copied. Select the line and copy it.",
  "preservation_settings.places_title": "Where copies are kept",
  "preservation_settings.second":
    "{set, select, yes {The server has a second storage location.} other {The server has no second storage location. Whoever runs the server sets one.}}",
  "preservation_settings.see_second": "See its copies",
  "preservation_settings.offsite":
    "{state, select, on {Off-site copies are on.} problem {Off-site copies are on, but aren't being sent.} other {Off-site copies are off.}}",
  "preservation_settings.see_offsite": "Off-site copies",
  // Storage health (S-595, D-782).
  "storage_health.tab": "Storage health",
  "storage_health.title": "Storage health",
  "storage_health.lead":
    "How well your stored files are looked after: how many good copies each has, when it was last checked, and what needs attention. Choose a number to see the files behind it.",
  "storage_health.not_permitted": "Only system managers can see storage health.",
  "storage_health.unreadable": "Storage health couldn't be read: {problem}",
  "storage_health.none": "No files are stored yet.",
  "storage_health.good":
    "Every file has a good copy, and none is failing its check or late for one.",
  "storage_health.attention":
    "{count, plural, one {# file is failing its check.} other {# files are failing their check.}} Look at these first.",
  "storage_health.late":
    "{count, plural, one {# file hasn't been checked in {days} days.} other {# files haven't been checked in {days} days.}} The background job may not be running often enough.",
  "storage_health.last": "Last check: {when, date, medium}.",
  "storage_health.never": "The background job hasn't checked a file again yet.",
  "storage_health.copies_title": "Good copies of each file",
  "storage_health.copies_caption": "Files by how many good copies they have",
  "storage_health.copies_col": "Good copies",
  "storage_health.copies": "{count, plural, =0 {None} one {# copy} other {# copies}}",
  "storage_health.copies_help": "Three is the usual advice, one of them somewhere else. {places}",
  "storage_health.places":
    "{second, select, yes {This server keeps a second copy} other {This server has no second storage location}}{offsite, select, on {, and off-site copies are on.} problem {, and off-site copies are on but not being sent.} other {, and off-site copies are off.}}",
  "storage_health.checks_title": "What needs attention",
  "storage_health.checks_caption": "Files by what needs attention",
  "storage_health.col_what": "What",
  "storage_health.col_files": "Files",
  "storage_health.col_size": "Size",
  "storage_health.see": "{count}: see the files. {what}",
  "storage_health.list.all": "All stored files",
  "storage_health.list.no_good_copy": "No good copy known",
  "storage_health.list.one_copy": "Only one good copy",
  "storage_health.list.failing": "Failing their check: changed, missing or unreadable",
  "storage_health.list.never_checked": "Not checked again since they were uploaded",
  "storage_health.list.overdue": "Late for their check",
  "storage_health.list.at_risk": "In a format at risk",
  "storage_health.list.no_offsite": "No off-site copy",
  "storage_health.list.never_scanned": "Never scanned for viruses",
  "storage_health.list_none": "No files.",
  "storage_health.col_file": "File",
  "storage_health.col_copies": "Good copies",
  "storage_health.col_check": "Last check",
  "storage_health.col_offsite": "Off-site",
  "storage_health.col_format": "Format",
  "storage_health.col_scan": "Virus scan",
  "storage_health.other_kind":
    "Not a record's file (an accession or deed paper, a logo or another copy)",
  "storage_health.record": "in {title}",
  "storage_health.check":
    "{outcome, select, ok {Unchanged, {when, date, medium}} mismatch {Changed, {when, date, medium}} missing {Missing, {when, date, medium}} unreadable {Unreadable, {when, date, medium}} other {Not since its upload}}",
  "storage_health.last_good": "last good {when, date, medium}",
  "storage_health.second_failing":
    "{outcome, select, mismatch {second copy changed} missing {second copy missing} other {second copy unreadable}}",
  "storage_health.offsite_yes": "Yes, {when, date, medium}",
  "storage_health.no": "No",
  "storage_health.format_unknown": "Not identified yet",
  "storage_health.risk": "{format} (at risk)",
  "storage_health.scanned": "Clean, {when, date, medium}",
  "storage_health.infected": "Infected",
  "storage_health.not_scanned": "Never",
  "storage_health.more": "Show more",
  "storage_health.close": "Close the list",
  // Off-site copies (S-594, D-781).
  "offsite.tab": "Off-site copies",
  "offsite.title": "Off-site copies",
  "offsite.lead":
    "Copies of your files in your organization's own storage somewhere else, so a fire, a flood or a lost server doesn't take the only ones. It works with any S3-compatible service, such as Backblaze B2, Wasabi or Amazon S3. You open the account and pay for it.",
  "offsite.not_permitted": "Only system managers can set up off-site copies.",
  "offsite.unreadable": "The off-site copies couldn't be read: {problem}",
  "offsite.reauth": "To change off-site copies",
  "offsite.off": "Off-site copies are off. Nothing is sent anywhere.",
  "offsite.not_reached": "On. The background job starts within a few minutes.",
  "offsite.reached": "On. The storage last answered {when, date, medium}.",
  "offsite.problem_since": "Copies aren't being sent since {when, date, medium}: {problem}",
  "offsite.problem":
    "{problem, select, bad_address {the address isn't a bucket's.} not_https {the address must start with https://.} bad_region {the region is wrong for that bucket.} bad_keys {the access key isn't in the form a storage service gives.} secret_unreadable {the server's secret key has changed. Enter the storage's secret again.} private_address {the address is on a private network, which this server doesn't allow.} unreachable {the storage couldn't be reached.} stalled {the storage stopped answering.} refused {the storage refused the access key. Check that it may read, write, list and delete in that bucket.} missing {there is no bucket at that address.} other_organization {the storage belongs to another organization in Oculus.} other_install {the storage was filled by another copy of Oculus.} not_empty {that folder holds other files. Oculus only fills an empty one.} mark_lost {the storage no longer holds the file that marks it as yours. It may have been emptied.} other {the storage answered in a way Oculus doesn't understand.}}",
  "offsite.now_title": "What is there",
  "offsite.copied":
    "{count, plural, =0 {No files copied yet} one {# file copied, {size}} other {# files copied, {size}}}",
  "offsite.waiting":
    "{count, plural, one {# file waiting to be sent, {size}} other {# files waiting to be sent, {size}}}",
  "offsite.none_waiting": "No files waiting",
  "offsite.held_back":
    "{count, plural, one {# file held back: its copy here failed its check, or the virus scan found it infected} other {# files held back: their copies here failed their check, or the virus scan found them infected}}",
  "offsite.failing_title": "Couldn't be sent",
  "offsite.failing_line": "{name}: {why}",
  "offsite.failure":
    "{failure, select, source_gone {it isn't on this server.} source_changed {the copy on this server isn't what was uploaded. See Fixity checks.} occupied {a different file is already in its place off-site. Oculus leaves it alone.} not_right {it didn't arrive as it was sent. It is tried again.} too_large {it takes too long to send in one go. It is tried again.} missing {it is gone from the storage. It is sent again.} changed {the copy in the storage isn't what was sent.} other {the storage didn't take it. It is tried again.}}",
  "offsite.no_name": "a file with no name kept",
  "offsite.settings_title": "Your storage",
  "offsite.enabled": "Copy every file to this storage",
  "offsite.what_is_sent":
    "Every original is sent: files on public records and private ones, accession and deed papers, and logos. Anyone who can open the storage can read them, so keep the bucket private.",
  "offsite.address": "Address",
  "offsite.address_help":
    "The service's address, then your bucket's name, then a folder if you like: https://s3.us-west-002.backblazeb2.com/my-bucket/oculus. The folder must be empty.",
  "offsite.region": "Region",
  "offsite.region_help": "As the service names it, such as us-west-002.",
  "offsite.key_id": "Access key ID",
  "offsite.key_id_help": "A key that may read, write, list and delete in that bucket only.",
  "offsite.secret": "Access key secret",
  "offsite.secret_help":
    "Kept encrypted and never shown again. Enter it again when you change the address or the key.",
  "offsite.secret_saved": "Saved, ending {hint}; leave empty to keep it",
  "offsite.bags": "Copy finished bags too",
  "offsite.take_over":
    "This Oculus was restored or moved, and the storage is its own now. Tick this only if the other copy of Oculus is no longer used.",
  "offsite.save": "Save",
  "offsite.saved_on": "Saved. Copying starts within a few minutes.",
  "offsite.saved_off": "Saved. Off-site copies are off; what was sent stays there.",
  "offsite.check": "Check the storage",
  "offsite.check_ok": "The storage answered, and it is yours to use.",
  "offsite.check_problem": "The storage can't be used: {problem}",
  "offsite.conflict": "Someone else saved these settings meanwhile. Look at them again, then save.",
  "offsite.two_step":
    "These settings decide where every file is sent, so your account needs two-step sign-in. Set it up first.",
  "offsite.only_title": "Kept only off-site",
  "offsite.only_lead":
    "When a record is withdrawn or a file is removed here, its off-site copy stays until someone deletes it here.",
  "offsite.only_none": "Nothing is kept only off-site.",
  "offsite.only_count":
    "{count, plural, one {# file, {size}, is no longer in Oculus.} other {# files, {size}, are no longer in Oculus.}}",
  "offsite.copy_line": "{name}, {size}, copied {when, date, medium}.",
  "offsite.listed": "The {count} newest are listed.",
  "offsite.bags_title": "Bags off-site",
  "offsite.remove_one": "Delete",
  "offsite.remove_one_label": "Delete {name} from the off-site storage",
  "offsite.remove_all": "Delete them all",
  "offsite.removal_waiting": "Being deleted within a few minutes.",
  "offsite.removal_asked":
    "{count, plural, =0 {Nothing was deleted: it is in use again, or was already asked for.} one {# copy will be deleted within a few minutes.} other {# copies will be deleted within a few minutes.}}",
  "offsite.confirm_title": "Delete from the off-site storage?",
  "offsite.confirm_label": "Delete for good",
  "offsite.confirm_all":
    "{count, plural, one {The # file kept only off-site is deleted for good. It may be the last copy.} other {All # files kept only off-site are deleted for good. They may be the last copies.}}",
  "offsite.confirm_one": "{name} is deleted for good. It may be the last copy.",
  // Two-way Archivematica (T-144b6, D-548).
  "preservation.history.archivematica":
    "In the organization's Archivematica: AIP {aip}, its file {file}, linked {when, date, medium}.",
  "preservation.history.archivematica_dip": "Access copy (DIP): {dip}.",
  "preservation.archivematica.tab": "Archivematica",
  "preservation.archivematica.title": "Archivematica",
  "preservation.archivematica.lead":
    "Send finished bags (from the Bags tab) to your organization's own Archivematica. Oculus copies a bag into the transfer folder as a zipped bag, starts the transfer with your processing configuration, follows it, and once Archivematica has stored the AIP links each file to the file Archivematica keeps of it, and to the access copy (DIP) when there is one. It takes a few minutes to start; Archivematica's own work can take much longer.",
  "preservation.archivematica.not_permitted": "Only system managers can set up Archivematica.",
  "preservation.archivematica.unreadable": "Archivematica's settings couldn't be read: {problem}",
  "preservation.archivematica.reauth":
    "Enter your password again to change Archivematica's settings or send a bag.",
  "preservation.archivematica.no_hosts":
    "This server can't reach any Archivematica yet: its operator lists the Dashboard's and Storage Service's hosts in OCULUS_ARCHIVEMATICA_HOSTS.",
  "preservation.archivematica.hosts": "Hosts this server may reach: {hosts}.",
  "preservation.archivematica.private_allowed": "Addresses on private networks are allowed.",
  "preservation.archivematica.folder_shared":
    "No bag can be sent: another organization's Archivematica reads the same transfer folder, so it could read this organization's bags. The server's operator gives each organization a folder of its own.",
  "preservation.archivematica.own_folder_setting":
    "To give this organization its own, the operator sets, with that folder's full path:",
  "preservation.archivematica.own_folder":
    "Bags go in this organization's own transfer folder, so the path in the location above is that folder's.",
  "preservation.archivematica.already_sent":
    "This bag was sent before. Look at the list again, and confirm to send it a second time.",
  "preservation.archivematica.again.title": "Send this bag again?",
  "preservation.archivematica.again.done":
    "Archivematica already holds this bag, sent {when}, as the package {aip}. Sending it again makes a second package of the same files there; it replaces nothing.",
  "preservation.archivematica.again.maybe":
    "This bag was sent {when} and may have reached Archivematica: look at its dashboard first. Sending it again may make a second package of the same files there.",
  "preservation.archivematica.again.yes": "Send it again",
  "preservation.archivematica.sent_before": "Sent before, {when}",
  "preservation.archivematica.folder_problem":
    "The transfer folder can't be used ({code}): the server's operator sets OCULUS_ARCHIVEMATICA_TRANSFER_DIR to a folder Archivematica reads through a transfer source location.",
  "preservation.archivematica.settings_title": "Your Archivematica",
  "preservation.archivematica.enabled": "Send bags to this Archivematica",
  "preservation.archivematica.dashboard_url": "Dashboard address (https://…)",
  "preservation.archivematica.dashboard_user": "Dashboard user name",
  "preservation.archivematica.dashboard_key": "Dashboard API key",
  "preservation.archivematica.storage_url": "Storage Service address (https://…)",
  "preservation.archivematica.storage_user": "Storage Service user name",
  "preservation.archivematica.storage_key": "Storage Service API key",
  "preservation.archivematica.location_uuid": "Transfer source location's UUID",
  "preservation.archivematica.location_path":
    "The transfer folder's path inside that location (empty if it is the location itself)",
  "preservation.archivematica.processing_config": "Processing configuration",
  "preservation.archivematica.key_saved": "Saved, ending {hint}; leave empty to keep it",
  "preservation.archivematica.save": "Save",
  "preservation.archivematica.saved": "Saved.",
  "preservation.archivematica.conflict":
    "Someone changed these settings since you opened them. Reload the page and try again.",
  "preservation.archivematica.two_step":
    "This needs a two-step sign-in method in use on your account: set one up first.",
  "preservation.archivematica.send_title": "Send a bag",
  "preservation.archivematica.send_unavailable":
    "Set up Archivematica and turn it on (and have the operator set the transfer folder) to send bags.",
  "preservation.archivematica.no_bags": "No finished bags yet: make one in the Bags tab.",
  "preservation.archivematica.contents_public": "(what the public sees)",
  "preservation.archivematica.contents_full": "(everything)",
  "preservation.archivematica.send": "Send to Archivematica",
  "preservation.archivematica.asked": "Asked for. The bag is sent within a few minutes.",
  "preservation.archivematica.one_at_a_time":
    "One bag is sent at a time: another can be sent when this one is finished.",
  "preservation.archivematica.list_title": "Bags sent",
  "preservation.archivematica.none": "No bags sent yet.",
  "preservation.archivematica.asked_at": "asked for {when, date, medium}.",
  "preservation.archivematica.state.copying": "being copied to the transfer folder",
  "preservation.archivematica.state.sending": "being sent",
  "preservation.archivematica.state.transferring": "Archivematica is checking the transfer",
  "preservation.archivematica.state.ingesting": "Archivematica is making the AIP",
  "preservation.archivematica.state.linking": "the AIP is stored; linking the files",
  "preservation.archivematica.state.done": "finished",
  "preservation.archivematica.state.failed": "stopped",
  "preservation.archivematica.waiting_for_person":
    "Archivematica is waiting for someone to make a choice on its dashboard.",
  "preservation.archivematica.failed_row": "Why: {code}.",
  "preservation.archivematica.done_row":
    "{linked, plural, one {# file} other {# files}} linked of {sent, plural, one {# sent} other {# sent}}.",
  "preservation.archivematica.aip": "AIP:",
  "preservation.archivematica.dip": "DIP:",
  "preservation.archivematica.looking_for_dip":
    "No access copy (DIP) yet; Oculus looks for one for 30 days.",
  // The first-time path through the wizards (S-543, D-579): plain words per step.
  "wizard.first_time.toggle": "First time cataloguing? Explain each step in plain words",
  "wizard.first_time.toggle_help":
    "Each step says what it is for and gives an example. You can turn this off at any time.",
  "wizard.first_time.whats_this": "What's this?",
  "wizard.first_time.example": "For example: {example}",
  "wizard.first_time.archival_name": "Archivists call this: {name}",
  "wizard.first_time.optional":
    "Optional. Skip it if you aren't sure: a staff member can add this later.",
  "wizard.first_time.steps": "The steps",
  "wizard.first_time.current": "{name} (this step)",
  "wizard.first_time.summary": "Here is what you told us",
  "wizard.first_time.summary_lead":
    "Read it through. Choose Edit beside anything to change it. Nothing is saved until you choose Save.",
  "wizard.first_time.expert_question": "More details for experienced archivists",
  "wizard.first_time.expert_why":
    "These details follow the rules archivists use. A staff member can add them later, so most people leave this off.",
  "wizard.first_time.expert_show": "Show the details for experienced archivists",
  "wizard.first_time.expert_on": "Shown",
  "wizard.first_time.expert_off": "Left for a staff member",
  // A term chosen from ordinary words (S-543): no address or code to paste.
  "wizard.term.search": "Type a few ordinary words",
  "wizard.term.search_help": "For example: fishing boats, a church picnic, the 1900 storm.",
  "wizard.term.find": "Find matching words",
  "wizard.term.finding": "Looking…",
  "wizard.term.suggestions": "Matching words: choose one",
  "wizard.term.used": "Already used on this site",
  "wizard.term.starters": "Common choices",
  "wizard.term.none": "Nothing matched. Try other words, or use your own words.",
  "wizard.term.use_own": "Use my own words",
  "wizard.term.own_note":
    "Your own words are kept as they are, and a staff member matches them to the standard words later.",
  "wizard.term.chosen": "Chosen",
  "wizard.term.remove": "Remove {label}",
  "wizard.term.remove_button": "Remove",
  "wizard.term.problem": "The look-up didn't answer. Use your own words for now.",
  "wizard.term.no_lookup":
    "Type the words you would use to describe it. A staff member matches them to the standard words later.",
  // The plain words of each kind of step (S-543): question, why, what's this, example.
  "wizard.plain.item_kind.question": "Which type fits it best?",
  "wizard.plain.item_kind.why": "It decides which questions come next.",
  "wizard.plain.item_kind.explain":
    "Pick the kind that fits best: a photograph, a letter or other paper, an object, a book, a recording. If none fits, choose Not sure.",
  "wizard.plain.item_kind.example":
    "A picture printed on paper is a photograph, even if it is in an album.",
  "wizard.plain.item_title.question": "Give it a short name",
  "wizard.plain.item_title.why": "The name is how people will see it in lists and searches.",
  "wizard.plain.item_title.explain":
    "Say what it is in a few words, as you would to a friend. You can improve it later. Once the record is published, anyone can read it.",
  "wizard.plain.item_title.example": "Shrimp boats at the Dickinson Bayou dock",
  "wizard.plain.item_files.question": "Add a photo or scan of it",
  "wizard.plain.item_files.why": "A picture lets people see it without handling the original.",
  "wizard.plain.item_files.explain":
    "Take a photo with your phone, or choose files already on this device. For a stack of photos, choose them all and make one item for each.",
  "wizard.plain.item_files.example":
    "A phone photo of the front of a postcard, then one of the back.",
  "wizard.plain.person_kind.question": "Is it one person, a family or a group?",
  "wizard.plain.person_kind.why": "Names of people, families and groups are written differently.",
  "wizard.plain.person_kind.explain":
    "Choose an organization for a business, church, club or school, and a family for a whole household.",
  "wizard.plain.person_kind.example": "The Dickinson Volunteer Fire Department is an organization.",
  "wizard.plain.person_name.question": "What is their name?",
  "wizard.plain.person_name.why": "Everything that mentions them will be linked to this name.",
  "wizard.plain.person_name.explain":
    "Type the name in its parts; Oculus puts them in the order libraries use, last name first. Leave out anything you don't know.",
  "wizard.plain.person_name.example": "First name Mary, last name Smith, born 1890.",
  "wizard.plain.person_dates.question": "When did they live, or when did it exist?",
  "wizard.plain.person_dates.why": "Dates tell apart people with the same name.",
  "wizard.plain.person_dates.explain":
    "Years of birth and death for a person, or of founding and closing for a group. Approximate years are fine; leave out a living person's birth date.",
  "wizard.plain.person_dates.example": "1880 to 1950; about 1900 to 1962.",
  "wizard.plain.subject.question": "Topics: what is this item about?",
  "wizard.plain.subject.why": "Topics let people find everything about the same thing.",
  "wizard.plain.subject.explain":
    "Type a few ordinary words for what it shows or is about, and choose from what Oculus suggests. If nothing fits, use your own words: a staff member matches them later.",
  "wizard.plain.subject.example": "A photo of a 1915 flood: floods, and the town's name.",
  "wizard.plain.genre.question": "What form is it in?",
  "wizard.plain.genre.why": "The form lets people find every postcard, every map, every diary.",
  "wizard.plain.genre.explain":
    "Say what kind of thing it is physically or what it was made to be, not what it shows.",
  "wizard.plain.genre.example": "Postcards; Diaries; Maps.",
  "wizard.plain.description.question": "Describe it in a few sentences",
  "wizard.plain.description.why": "This is what most people read first.",
  "wizard.plain.description.explain":
    "Say what you see or what it says, who or what is in it, and anything you know about it. Plain sentences are best. Say when you are guessing.",
  "wizard.plain.description.example":
    "Three men stand on the deck of a shrimp boat. A sign on the cabin reads Mary Ann. Probably taken in the 1950s.",
  "wizard.plain.date.question": "When was it made?",
  "wizard.plain.date.why": "Dates let people find things from the same time.",
  "wizard.plain.date.explain":
    "An exact date is not needed. If you are not sure, say it in words below, such as about 1920 or the 1950s, and Oculus writes the date for you.",
  "wizard.plain.date.example": "About 1920; the 1950s; June 5, 1920.",
  "wizard.plain.creator.question": "Who made it?",
  "wizard.plain.creator.why": "Linking the maker keeps everything they made together.",
  "wizard.plain.creator.explain":
    "The photographer, writer, artist or maker, if anyone knows. Start typing the name and choose it if it is already here.",
  "wizard.plain.creator.example": "The studio stamp on the back says Smith Studio, Galveston.",
  "wizard.plain.storage.question": "Where is the original kept?",
  "wizard.plain.storage.why": "This is how the next person finds it on the shelf.",
  "wizard.plain.storage.explain":
    "Write the room, shelf and box, as they are labelled. This is never shown to the public.",
  "wizard.plain.storage.example": "Back room, shelf 3, box 12.",
  "wizard.plain.place.question": "Where is it from, or what place does it show?",
  "wizard.plain.place.why": "Places let people find everything about their town or street.",
  "wizard.plain.place.explain":
    "The town, street or building it shows or comes from. Start with the most exact place you know.",
  "wizard.plain.place.example": "Dickinson, Texas; the old railroad depot.",
  "wizard.plain.rights.question": "Who may use it, and how?",
  "wizard.plain.rights.why": "It decides whether it can be put online and copied.",
  "wizard.plain.rights.explain":
    "Pick the choice that matches what you know. If you don't know who owns the copyright, choose the one that says it is not known, or skip it for a staff member.",
  "wizard.plain.rights.example": "A family snapshot from the 1940s whose photographer is unknown.",
  "wizard.plain.extent.question": "How big is it, or how much is there?",
  "wizard.plain.extent.why": "Size helps people know what to expect and staff know where it fits.",
  "wizard.plain.extent.explain": "Measure it, or count the pages or pieces. Say the unit.",
  "wizard.plain.extent.example": "8 x 10 inches; 1 album, 42 pages.",
  "wizard.plain.material.question": "What is it made of?",
  "wizard.plain.material.why": "Materials help with care and with finding similar things.",
  "wizard.plain.material.explain": "Say what it is made of or printed on, as far as you can tell.",
  "wizard.plain.material.example": "Black-and-white print on paper; cast iron.",
  "wizard.plain.source.question": "How did it come to us?",
  "wizard.plain.source.why":
    "It is the start of the item's history, and records what the giver was promised.",
  "wizard.plain.source.explain":
    "Who gave or lent it and when, if you know. If it was simply found in the collection, say so.",
  "wizard.plain.source.example": "Given by the Jones family in 1998.",
  "wizard.plain.language.question": "What language is it in?",
  "wizard.plain.language.why": "People search for things in their own language.",
  "wizard.plain.language.explain":
    "The language of any writing or speech in it. Leave it empty if there is none.",
  "wizard.plain.language.example": "English; Spanish.",
  // The examples for a kind of site's templates (S-577, T-177's profiles).
  "wizard.plain.item_title.example.fine_art": "Harbor at Dusk, oil on canvas",
  "wizard.plain.item_title.example.anthropology_archaeology":
    "Shell-tempered pottery sherd from the bayou site",
  "wizard.plain.item_title.example.natural_history": "Blue crab, collected at the bayou mouth",
  "wizard.plain.item_title.example.small_library":
    "A History of the Gulf Coast Railroad, first edition",
  "wizard.plain.description.example.fine_art":
    "A small oil painting of fishing boats in an orange evening light, signed lower right.",
  "wizard.plain.description.example.anthropology_archaeology":
    "A rim sherd with incised lines, found in the second test pit, with charcoal nearby.",
  "wizard.plain.description.example.natural_history":
    "An adult male crab, dried, with both claws; one leg is missing.",
  "wizard.plain.description.example.small_library":
    "A bound history of the local railroad, with fold-out maps and the author's signature.",
  "wizard.plain.creator.example.fine_art": "The artist's signature, lower right: J. Invented.",
  "wizard.plain.creator.example.anthropology_archaeology":
    "Made by the people who lived at the bayou site; maker unknown.",
  "wizard.plain.creator.example.natural_history": "Collected by the museum's 1978 field survey.",
  "wizard.plain.creator.example.small_library":
    "Written by an invented local author; printed by a Galveston press.",
  "wizard.plain.material.example.fine_art": "Oil on canvas; bronze on a marble base.",
  "wizard.plain.material.example.anthropology_archaeology": "Fired clay with crushed shell.",
  "wizard.plain.material.example.natural_history": "Dried specimen; in alcohol.",
  "wizard.plain.material.example.small_library": "Cloth binding; paperback.",
  "wizard.plain.extent.example.fine_art": "24 x 36 inches, framed.",
  "wizard.plain.extent.example.anthropology_archaeology": "1 sherd, 5 cm across.",
  "wizard.plain.extent.example.natural_history": "1 specimen, 14 cm across the shell.",
  "wizard.plain.extent.example.small_library": "1 volume, 312 pages.",
  "wizard.plain.date.example.fine_art": "Painted about 1935; 1960s.",
  "wizard.plain.date.example.anthropology_archaeology":
    "Excavated June 1987; made about AD 800 to 1200.",
  "wizard.plain.date.example.natural_history": "Collected May 12, 1978.",
  "wizard.plain.date.example.small_library": "Published 1922; reprinted 1950.",
  "wizard.plain.subject.example.fine_art": "A seascape: harbors, boats, sunsets.",
  "wizard.plain.subject.example.anthropology_archaeology":
    "Pottery; shell middens; the site's name.",
  "wizard.plain.subject.example.natural_history": "Crabs; estuaries; the place it was found.",
  "wizard.plain.subject.example.small_library": "Railroads; the history of the town.",
  "wizard.plain.place.example.fine_art": "Painted at the harbor in Galveston, Texas.",
  "wizard.plain.place.example.anthropology_archaeology": "The bayou site, test pit 2, 40 cm down.",
  "wizard.plain.place.example.natural_history": "Mouth of the bayou, Galveston County, Texas.",
  "wizard.plain.place.example.small_library": "Published in Houston, Texas.",
  "wizard.plain.history.question": "What do you know about their life or history?",
  "wizard.plain.history.why":
    "A few lines help people tell them apart from others with the same name.",
  "wizard.plain.history.explain":
    "When and where they lived or worked and what they did. A few sentences are enough.",
  "wizard.plain.history.example": "Ran a grocery store on Main Street from 1920 to 1955.",
  "wizard.plain.occupation.question": "What work did they do?",
  "wizard.plain.occupation.why": "People often search by trade or role.",
  "wizard.plain.occupation.explain": "Their job, trade or role, in everyday words.",
  "wizard.plain.occupation.example": "Shrimper; schoolteacher.",
  "wizard.plain.identifier.question": "A number or code for it",
  "wizard.plain.identifier.why": "Numbers tie the record to labels and other systems.",
  "wizard.plain.identifier.explain":
    "Only if the item already has a number written on it or a staff member gave you one. Otherwise leave it: staff add it.",
  "wizard.plain.identifier.example": "1998.12.4, written on the back in pencil.",
  "wizard.plain.expert_detail.question": "A detail for experienced archivists",
  "wizard.plain.expert_detail.why": "It follows the rules archivists use to describe collections.",
  "wizard.plain.expert_detail.explain":
    "Fill it in only if you know these rules or a staff member told you what to write. Otherwise leave it empty: a staff member fills it in.",
  "wizard.plain.expert_detail.example": "Item, for one photograph described on its own.",
  "wizard.plain.notes.question": "Anything else to note?",
  "wizard.plain.notes.why": "Notes keep what you know that doesn't fit anywhere else.",
  "wizard.plain.notes.explain":
    "Notes are for staff and are not shown to the public unless staff choose to.",
  "wizard.plain.notes.example":
    "The corner is torn; the donor says the man on the left is her grandfather.",
  // Catalog an item: the photo or scan step, batch mode and the date's note (S-471, D-578).
  // S-931: wizards on their own screens, and "What do you have?".
  "wizard.here.pick_up": "Pick up where you left off",
  "wizard.here.drafts_lead":
    "What you started for {siteName} and haven't finished, saved as you went. Only you see these. To start something new, use the button on its own screen: items on Item records, loans on Loan book, donations on Accessions, and so on.",
  "wizard.here.use_the_wizard": "Use the wizard",
  "wizard.here.move": "Move",
  "wizard.here.lend": "Lend",
  "wizard.here.deaccession": "Deaccession",
  "wizard.have.question": "What do you have?",
  "wizard.have.why":
    "Pick the one that sounds most like it. Oculus uses it to ask the right questions, and you can change it before you save.",
  "wizard.have.choose": "Choose one of these first. If none sounds right, pick the closest.",
  "wizard.have.photo.label": "A photo",
  "wizard.have.photo.hint": "A print, a slide, a negative",
  "wizard.have.document.label": "A document",
  "wizard.have.document.hint": "A letter, a deed, a newspaper",
  "wizard.have.object.label": "An object you can hold",
  "wizard.have.object.hint": "A tool, a uniform, a sign",
  "wizard.have.recording.label": "A recording",
  "wizard.have.recording.hint": "A tape, a video",
  "wizard.have.container.label": "A box, folder or album",
  "wizard.have.container.hint": "Something that holds many things, described as one",
  "wizard.have.person.label": "A person, family or group",
  "wizard.have.person.hint": "Someone your items are about, or who made them",
  "wizard.have.place.label": "A place or building",
  "wizard.have.place.hint": "A town, a street, a house, a church",
  "wizard.have.event.label": "An event",
  "wizard.have.event.hint": "A storm, a parade, an opening day",
  "wizard.have.not_sure.label": "I'm not sure",
  "wizard.have.not_sure.hint": "A couple of easy questions will work it out",
  "wizard.have.ask_why":
    "There is no wrong answer: pick the closest, and change it later if you need to.",
  "wizard.have.like.question": "What is it like?",
  "wizard.have.like.one.label": "One thing I can pick up",
  "wizard.have.like.one.hint": "A single picture, paper, tape or object",
  "wizard.have.like.many.label": "Many things kept together",
  "wizard.have.like.many.hint": "A box of letters, a folder of papers, an album of photos",
  "wizard.have.like.none.label": "Not a thing: someone, somewhere or something that happened",
  "wizard.have.like.none.hint": "You want a record about it, so your items can point to it",
  "wizard.have.which.question": "Which is closest?",
  "wizard.have.which.photo.label": "It is a picture taken with a camera",
  "wizard.have.which.photo.hint": "On paper, film or glass",
  "wizard.have.which.document.label": "It is mostly writing or printing",
  "wizard.have.which.document.hint": "Handwritten, typed or printed, on paper",
  "wizard.have.which.recording.label": "It has to be played",
  "wizard.have.which.recording.hint": "You need a machine to hear it or watch it",
  "wizard.have.which.object.label": "None of these, or I can't tell",
  "wizard.have.which.object.hint": "Anything else you can hold",
  "wizard.have.which.person.label": "Someone",
  "wizard.have.which.person.hint": "One person, a family, a club or a business",
  "wizard.have.which.place.label": "Somewhere",
  "wizard.have.which.place.hint": "You could find it on a map",
  "wizard.have.which.event.label": "Something that happened",
  "wizard.have.which.event.hint": "It has a date, or it went on for a while",
  "wizard.have.fill.type.photo": "Still Image",
  "wizard.have.fill.type.document": "Text",
  "wizard.have.fill.type.object": "Physical Object",
  "wizard.have.fill.format.photo": "Photograph",
  "wizard.have.fill.format.document": "Document",
  "wizard.have.fill.format.recording": "Recording",
  "wizard.add_item.which_type": "Which type is it?",
  "wizard.add_item.back_to_items": "Back to item records",
  "wizard.add_item.recording_question": "Add the recording, or a photo of it",
  "wizard.add_item.recording_why":
    "If you have it as a sound or video file, add it here. A photo of the tape or its label helps too. You can also add either from the record later.",
  "wizard.add_item.parent_question": "Is it part of a collection?",
  "wizard.add_item.parent_why":
    "A box or folder is easier to find inside the collection it belongs to. You can file it later.",
  "wizard.add_item.parent_find": "Find the collection",
  "wizard.add_item.parent_chosen": "Part of: {title}",
  "records.kind_hint.object": "One thing: a photo, a letter, a tool, a tape",
  "records.kind_hint.archival_unit":
    "A box, folder or album holding many things, or a whole collection",
  "records.kind_hint.digital_asset": "A scan, photo or recording file of something",
  "records.kind_hint.agent": "Someone your items are about, or who made them",
  "records.kind_hint.place": "A town, a street, a building",
  "records.kind_hint.event": "Something that happened: a storm, a parade",
  "admin.wizard.wizard.your_answers_are_saved":
    "Your answers are saved after every step, so you can stop and pick this up later from the screen you started on, or from {link}.",
  "wizard.add_item.files_question": "Add a photo or scan",
  "wizard.add_item.files_why":
    "A photo or scan lets people see the item without handling it. You can also add it from the record later.",
  "wizard.add_item.choose_files": "Choose photos or files",
  "wizard.add_item.take_photo": "Take a photo",
  "wizard.add_item.choose_folder": "Choose a folder",
  "wizard.add_item.chosen_files": "Chosen files",
  "wizard.add_item.remove_file": "Remove {name}",
  "wizard.add_item.batch": "Make a separate item for each photo",
  "wizard.add_item.batch_help":
    "For a stack of photos: each becomes its own draft item with these answers, numbered 1, 2, 3 after the name.",
  "wizard.add_item.files_lost":
    "{count, plural, one {You chose # file} other {You chose # files}} before ({names}). Files aren't kept with an unfinished wizard: choose them again.",
  "wizard.add_item.files_answer": "{count, plural, one {# file} other {# files}}: {names}",
  "wizard.add_item.files_answer_batch":
    "{count, plural, one {# file} other {# files}}, one item each: {names}",
  "wizard.add_item.batch_title": "{title} ({n} of {total})",
  "wizard.add_item.batch_saved": "{count, plural, one {# item} other {# items}}",
  "wizard.add_item.saved_draft": "a draft record",
  "wizard.add_item.saved_drafts": "draft records",
  "wizard.add_item.saved_for_approval_many": "records sent for approval",
  "wizard.add_item.files_failed":
    "{what}; {names} couldn't be added: open the record and add it from Files",
  "wizard.add_item.batch_stopped":
    "{done, plural, one {# item was} other {# items were}} saved before this problem; the photos still listed here are the ones left. {problem}",
  "wizard.add_item.date_note": "kept as a note: {note}",
  "admin.wizard.deed_form.title": "Make a deed of gift form",
  "admin.wizard.deed_form.no_rights":
    "Only system managers and donor managers can make deed forms. Ask one of them.",
  "admin.wizard.deed_form.lead":
    "Start from a starter or a copy of your own, choose what the donor is asked, and save it as a draft. Nothing reaches a donor until the person who approves deed wording has approved it.",
  "admin.wizard.deed_form.start_from": "Start from",
  "admin.wizard.deed_form.name": "Name of the form",
  "admin.wizard.deed_form.no_organization":
    "Your organization's name isn't set yet. Set it in your organization's settings.",
  "admin.wizard.deed_form.organization_is": "The form will say it is given to {name}.",
  "admin.wizard.deed_form.restrictions": "Include the restrictions question",
  "admin.wizard.deed_form.disposal": "Include the question on items you don't keep",
  "admin.wizard.deed_form.copyright": "Who keeps the copyright?",
  "admin.wizard.deed_form.preview_as": "Show the form",
  "admin.wizard.deed_form.preview_phone": "On a phone",
  "admin.wizard.deed_form.preview_paper": "Printed",
  "admin.wizard.deed_form.preview_phone_label": "The form on a donor's phone",
  "admin.wizard.deed_form.preview_paper_label": "The form as the printed page",
  "admin.wizard.deed_form.preview_conditional": "(shown only for some answers)",
  "admin.wizard.deed_form.preview_pdf_note":
    "The PDF itself is made from approved wording only, so it is on the form's page once the wording is approved.",
  "admin.wizard.deed_form.preview_failed": "The preview couldn't be shown: {problem}",
  "admin.wizard.deed_form.ready":
    "Choose Next to check your answers, then save the form as a draft.",
  "admin.wizard.donation.take_photo": "Take a photo",
  "admin.wizard.donation.choose_photos": "Choose photos",
  "admin.wizard.donation.photos": "Photos to attach",
  "admin.wizard.donation.photos_lost":
    "{count, plural, one {A photo was chosen before ({names}), but photos aren't kept with an unfinished wizard: take or choose it again.} other {# photos were chosen before ({names}), but photos aren't kept with an unfinished wizard: take or choose them again.}}",
  "admin.wizard.donation.photos_failed":
    "{count, plural, one {A photo wasn't attached ({names}): add it on the accession's page.} other {# photos weren't attached ({names}): add them on the accession's page.}}",
  "admin.wizard.donation.deed_now": "Get the deed of gift signed now",
  "admin.wizard.donation.title": "Log a donation",
  "admin.wizard.donation.no_rights": "Your role on this site doesn't include logging donations.",
  "admin.wizard.donation.lead":
    "Someone brought something in: who, what, whether it is a gift, a loan for study or not decided, and what the donor asked for. A gift becomes an accession; the others start an intake with a receipt.",
  "admin.wizard.donation.chosen": "Chosen:",
  "admin.wizard.donation.find_donor": "Find the donor in the catalog",
  "admin.wizard.donation.new_donor": "The donor isn't in the catalog yet: add them first",
  "admin.wizard.donation.thing": "What it is (line {n})",
  "admin.wizard.donation.how_many": "How many (line {n})",
  "admin.wizard.donation.remove_line": "Remove line {n}",
  "admin.wizard.donation.add_line": "Add another line",
  "admin.wizard.donation.kind": "What is it?",
  "admin.wizard.donation.arrived": "Arrived on",
  "admin.wizard.donation.goes_back": "Goes back by",
  "admin.wizard.donation.decide_by": "Decide by",
  "admin.wizard.donation.restrictions": "What the donor asked for",
  "admin.wizard.donation.number": "Number",
  "admin.wizard.donation.deed": "Deed of gift",
  "admin.wizard.donation.no_deed_yet":
    "A deed of gift comes if you later decide to accept it as a gift.",
  "admin.wizard.deed_gift.title": "Get a deed of gift signed",
  "admin.wizard.deed_gift.no_rights":
    "Your role on this site doesn't include donor links or deeds.",
  "admin.wizard.deed_gift.lead":
    "From an accession to a signed deed: which accession and form, what the deed covers, and how the donor signs: a QR code on their phone, an emailed link, this tablet, or a printed form scanned back.",
  "admin.wizard.deed_gift.accessions_failed":
    "The accessions couldn't be loaded. Try again in a moment.",
  "admin.wizard.deed_gift.chosen": "Chosen:",
  "admin.wizard.deed_gift.find_accession": "Find an accession by number or donor",
  "admin.wizard.deed_gift.none_waiting": "No accession waiting for a deed matches.",
  "admin.wizard.deed_gift.choose": "Choose",
  "admin.wizard.deed_gift.log_first": "The gift isn't an accession yet: log the donation first",
  "admin.wizard.deed_gift.no_approved_form":
    "No deed of gift form is approved yet. Make one with Make a deed of gift form, then have it approved.",
  "admin.wizard.deed_gift.form": "Deed of gift form",
  "admin.wizard.deed_gift.pick_accession_first": "Choose the accession first.",
  "admin.wizard.deed_gift.accession_failed": "The accession couldn't be loaded.",
  "admin.wizard.deed_gift.nothing_listed":
    "The accession lists nothing that arrived, so the deed would be empty. Fix the accession first.",
  "admin.wizard.deed_gift.list": "What the deed covers",
  "admin.wizard.deed_gift.list_help": "One thing on each line.",
  "admin.wizard.deed_gift.change_list": "Change the list",
  "admin.wizard.deed_gift.save_list": "Save the list on the accession",
  "admin.wizard.deed_gift.keep_list": "Keep it as it was",
  "admin.wizard.deed_gift.list_saved": "Saved on the accession.",
  "admin.wizard.deed_gift.list_stale":
    "Someone else changed this accession since you opened it. Reload the page and make the change again.",
  "admin.wizard.deed_gift.opened": "opened {day}",
  "admin.wizard.deed_gift.email_needed":
    "Add the donor's email address, or choose another way to sign.",
  "admin.wizard.deed_gift.how": "How will the donor sign?",
  "admin.wizard.deed_gift.site": "Site whose public pages open the form",
  "admin.wizard.deed_gift.days": "Days the link stays open (1 to 30)",
  "admin.wizard.deed_gift.email": "The donor's email address",
  "admin.wizard.deed_gift.standing": "Where the deed stands",
  "admin.wizard.deed_gift.not_marked_sent":
    "The deed went out, but the accession couldn't be marked sent. Mark it on the accession's deed screen.",
  "admin.wizard.deed_gift.deed_is": "The accession's deed is",
  "admin.wizard.deed_gift.printed_waiting":
    "Printed and waiting for its scan. Attach the signed scan below (it goes through the virus scan), then check it and mark the deed signed.",
  "admin.wizard.deed_gift.check_and_mark": "Check the scan and mark the deed signed",
  "admin.wizard.deed_gift.address_gone":
    "The link's address is shown only once. To show the QR code again, make a new link; the old one is withdrawn.",
  "admin.wizard.deed_gift.emailed": "The link was emailed to the donor.",
  "admin.wizard.deed_gift.qr_label": "QR code that opens the deed of gift form",
  "admin.wizard.deed_gift.qr_help":
    "The donor scans this with their phone camera. It holds only the link, which works once and expires.",
  "admin.wizard.deed_gift.open_tablet": "Open the form on this tablet",
  "admin.wizard.deed_gift.not_public":
    "This site has no public address here yet, so only the link's path is shown.",
  "admin.wizard.deed_gift.copy": "Copy the link",
  "admin.wizard.deed_gift.copied": "Copied",
  "admin.wizard.deed_gift.send_again": "Send again",
  "admin.wizard.deed_gift.show_again": "Show the QR code again",
  "admin.wizard.deed_gift.until": "open until",
  "admin.wizard.deed_gift.cancel_link": "Cancel this link",
  "admin.wizard.deed_gift.state_signed": "Signed",
  "admin.wizard.deed_gift.state_withdrawn": "Cancelled",
  "admin.wizard.deed_gift.state_expired": "Expired",
  "admin.wizard.deed_gift.state_sent": "Sent, not signed yet",
  "admin.wizard.reconcile.title": "File records that need sorting",
  "admin.wizard.reconcile.lead":
    "Pick one thing to look for. Records are read one at a time; those that don't have the problem are passed over, and each that does gets the one question that fixes it. Stop whenever you like: nothing is saved until you say so.",
  "admin.wizard.reconcile.look_for": "What should I look for?",
  "admin.wizard.reconcile.start": "Start",
  "admin.wizard.reconcile.scope": "Where to look",
  "admin.wizard.reconcile.which_set": "Which saved set",
  "admin.wizard.reconcile.which_collection": "Which collection",
  "admin.wizard.reconcile.choose": "Choose…",
  "admin.wizard.reconcile.no_sets":
    "You have no saved sets yet. Save one from the records list first.",
  "admin.wizard.reconcile.no_collections": "This site has no collections yet.",
  "admin.wizard.reconcile.names_help":
    "Names typed as plain text are grouped when they are likely one person, family or organization, so one answer links every record in the group. When nobody here has the name yet, you can add them from it.",
  "admin.wizard.reconcile.names_open": "Open Link typed names",
  "admin.wizard.reconcile.progress": "Looked at {looked}; sorted {fixed}.",
  "admin.wizard.reconcile.finished": "That is all of them: nothing more to sort for this.",
  "admin.wizard.reconcile.review_question":
    "This draft hasn't been sent for review. Is it ready to be?",
  "admin.wizard.reconcile.duplicate_question":
    "Another record has the same title. Open both and decide if they are the same thing:",
  "admin.wizard.reconcile.send": "Send for review and go to the next",
  "admin.wizard.reconcile.save_next": "Save and go to the next",
  "admin.wizard.reconcile.skip": "Not sure, skip",
  "admin.wizard.reconcile.not_a_duplicate": "Not a duplicate, go to the next",
  "admin.wizard.reconcile.full_form": "Open the full form",
  "admin.wizard.reconcile.records_with_no_date": "Records with no date",
  "admin.wizard.reconcile.records_with_no_rights_statement": "Records with no rights statement",
  "admin.wizard.reconcile.records_with_no_place": "Records with no place",
  "admin.wizard.reconcile.drafts_nobody_has_sent_for_review": "Drafts nobody has sent for review",
  "admin.wizard.reconcile.records_that_may_be_duplicates": "Records that may be duplicates",
  "admin.wizard.reconcile.names_typed_as_plain_text_a":
    "Names typed as plain text (a creator, say)",
  "admin.wizard.reconcile.every_record_of_this_site": "Every record of this site",
  "admin.wizard.reconcile.one_of_my_saved_sets": "One of my saved sets",
  "admin.wizard.reconcile.one_collection_and_everything_filed_in":
    "One collection and everything filed in it",
  "admin.wizard.reconcile.what_is_the_field": "What is the {field}?",
  "admin.wizard.reconcile.what_can_people_do_with_this": "What can people do with this? (rights)",
  "admin.wizard.reconcile.answer_the_question_first_or_choose":
    "Answer the question first, or choose Not sure, skip.",
  "admin.wizard.reconcile.someone_changed_this_record_since_you":
    "Someone changed this record since you opened it. Skip it, or open the full form.",
  "admin.wizard.movement.no_rights": "Your role on this site doesn't include recording this.",
  "admin.wizard.movement.chosen": "Chosen:",
  "admin.wizard.movement.new_person": "Not in the catalog yet: add them first",
  "admin.wizard.movement.thing": "What it is (line {n})",
  "admin.wizard.movement.how_many": "How many (line {n})",
  "admin.wizard.movement.condition": "Its condition (line {n})",
  "admin.wizard.movement.condition_help":
    "Scratches, loose parts, anything to watch. Leave empty if you haven't looked.",
  "admin.wizard.movement.remove_line": "Remove line {n}",
  "admin.wizard.movement.add_line": "Add another line",
  "admin.wizard.movement.find_item": "Find a catalogued item to add",
  "admin.wizard.movement.check_none":
    "Nothing on the list is catalogued yet, so no check is recorded on an item: write the condition on each line instead, or say Not sure.",
  "admin.wizard.movement.check_count":
    "{count, plural, one {The check is recorded on the # catalogued item.} other {The check is recorded on each of the # catalogued items.}}",
  "admin.wizard.movement.check_found": "Condition found",
  "admin.wizard.movement.check_by": "Checked by",
  "admin.wizard.movement.check_note": "What was seen (optional)",
  "admin.wizard.movement.print_receipt": "Print the receipt",
  "admin.wizard.entry.title": "Object entry",
  "admin.wizard.entry.lead":
    "Something has come in before it is accessioned, or may never be: whose it is, why, when, what it is and how it looked. It is saved as an open intake, with a receipt for the owner on its page.",
  "admin.wizard.entry.find_owner": "Find the owner in the catalog",
  "admin.wizard.entry.reason": "Why has it come in?",
  "admin.wizard.entry.arrived": "Arrived on",
  "admin.wizard.entry.how": "How did it arrive?",
  "admin.wizard.entry.due_back": "Due back on (if it is going back)",
  "admin.wizard.entry.accepted": "The owner accepted the receipt on",
  "admin.wizard.entry.said": "What the owner said about it",
  "admin.wizard.entry.number": "Entry number",
  "admin.wizard.exit.title": "Object exit",
  "admin.wizard.exit.lead":
    "Something is leaving, for good or for a while: why, who takes it, what, when and who allowed it. It is saved as a planned exit; mark it done on its page once the items have left.",
  "admin.wizard.exit.reason": "Why is it leaving?",
  "admin.wizard.exit.find_recipient": "Find who is taking it in the catalog",
  "admin.wizard.exit.leaves": "Leaves on",
  "admin.wizard.exit.due_back": "Due back on",
  "admin.wizard.exit.authorised_by": "Authorised by",
  "admin.wizard.exit.authorised_on": "Authorised on",
  "admin.wizard.exit.notes": "Packing and notes",
  "admin.wizard.exit.number": "Exit number",
  "admin.wizard.move.title": "Move objects",
  "admin.wizard.move.lead":
    "Scan or pick what is moving and where it goes, say why, and confirm. Each item's move is written down, and a box takes everything in it along.",
  "admin.wizard.loan_move.send_title": "Send out a loan",
  "admin.wizard.loan_move.send_lead":
    "Records a loan's items leaving: their condition, where they go and when.",
  "admin.wizard.loan_move.send_save": "Record the items leaving",
  "admin.wizard.loan_move.receive_title": "Receive borrowed items",
  "admin.wizard.loan_move.receive_lead":
    "Records a loan's items arriving: their condition, where you put them, and an intake with a receipt for the lender.",
  "admin.wizard.loan_move.receive_save": "Record the arrival",
  "admin.wizard.loan_move.no_intake":
    "The items are recorded as here, but no intake was made. {why}",
  "admin.wizard.loan_move.entry_receipt": "Print the receipt for entry {number}",
  "admin.wizard.loan_move.intakes_open":
    "The items went back, but these intakes couldn't be marked returned: {numbers}.",
  "admin.wizard.loan_move.return_title": "Return a loan",
  "admin.wizard.loan_move.return_lead":
    "Records a loan's items going back, with each one's condition beside what was found before.",
  "admin.wizard.loan_move.return_save": "Record the items going back",
  "admin.wizard.loan_move.no_rights": "You can't see loans: you need to view records on a site.",
  "admin.wizard.loan_move.chosen": "Chosen: loan",
  "admin.wizard.loan_move.choose": "Choose {number}",
  "admin.wizard.loan_move.due": "due {day}",
  "admin.wizard.loan_move.before": "Before: {condition}, checked by {name} on {day}",
  "admin.wizard.loan_move.loans_aria": "Loans with items to move",
  "admin.wizard.loan_move.none_to_move":
    "No agreed loan you may change has an item to move this way.",
  "admin.wizard.loan_move.waiting_agreement": "Not agreed yet, so nothing can leave:",
  "admin.wizard.loan_move.items_legend": "Items moving now",
  "admin.wizard.loan_move.no_check_before": "No condition check was made before.",
  "admin.wizard.loan_move.condition_of": "Condition of {name}",
  "admin.wizard.loan_move.found_on": "What you found on {name}",
  "admin.wizard.loan_move.worse":
    "This is worse than before. Say what changed, and tell the other party before anyone signs.",
  "admin.wizard.loan_move.checked_by": "Checked by",
  "admin.wizard.loan_move.checked_by_help": "Checks are recorded only when you say who made them.",
  "admin.wizard.loan_move.going_to": "Going to",
  "admin.wizard.loan_move.find_place": "Find the place (a room, shelf or box)",
  "admin.wizard.loan_move.no_places": "No place has that name.",
  "admin.wizard.loan_move.places": "Places",
  "admin.wizard.loan_move.new_place": "Another place at {name}",
  "admin.wizard.loan_move.new_place_help":
    "Name it if it isn't listed above, like the gallery or address. It is added to Storage as an outside place.",
  "admin.wizard.loan_move.day": "Day",
  "admin.wizard.loan_move.how": "How it travels",
  "admin.wizard.loan_move.some_refused": "Some items weren't moved:",
  "admin.wizard.loan_move.refused_list": "Items not moved",
  "admin.wizard.loan_move.checks_failed":
    "These items moved, but their condition check wasn't saved: {names}. Record it on each item.",
  "admin.wizard.loan_move.all_back": "Everything on this loan is back. Open the loan to close it.",
  "wizard.add_borrow.value_of": "Value of {name}",
  "wizard.add_borrow.total": "Value of the whole loan",
  "wizard.add_borrow.total_help":
    "Leave it empty to add up the items' values. Numbers only, like 2500.00.",
  "wizard.add_borrow.policy": "Which policy covers it?",
  "wizard.add_borrow.policy_insurer": "Insurer",
  "wizard.add_borrow.policy_number": "Policy number",
  "wizard.add_borrow.policy_help":
    "With an insurer, a number and its days, the policy is added to Insurance, naming this loan.",
  "wizard.add_borrow.policy_begins": "Policy begins",
  "wizard.add_borrow.policy_ends": "Policy ends",
  "wizard.add_borrow.policy_no_rights":
    "Naming the policy takes the Finances permission. Save the loan, then ask someone with Finances to add it under Insurance.",
  "wizard.add_borrow.policy_gone": "That policy is no longer there.",
  "wizard.add_borrow.policy_left": "The policy wasn't saved with this loan. {why}",
  "wizard.add_borrow.values_left":
    "Some items' values weren't saved as valuations. {why} They can be added on each item.",
  "admin.wizard.move.no_rights": "You can't see storage: you need to view records on a site.",
  "admin.wizard.move.scan_form": "Scan or type what is moving",
  "admin.wizard.move.scan_what": "Barcode of a box, or an item's number",
  "admin.wizard.move.add_code": "Add it",
  "admin.wizard.move.choices": "More than one item matches: choose one",
  "admin.wizard.move.nothing_found": "Nothing has the barcode or number “{code}”.",
  "admin.wizard.move.find_item": "Or find an item in the catalog",
  "admin.wizard.move.moving": "Moving:",
  "admin.wizard.move.box_line": "{name} (a box, with everything in it)",
  "admin.wizard.move.remove": "Remove {name}",
  "admin.wizard.move.going_to": "Going to:",
  "admin.wizard.move.scan_where_form": "Scan or type where it goes",
  "admin.wizard.move.scan_where": "Barcode of the box, shelf or room it goes to",
  "admin.wizard.move.use_code": "Use this place",
  "admin.wizard.move.no_such_place": "No storage place has the barcode “{code}”.",
  "admin.wizard.move.find_place": "Or find the place by name",
  "admin.wizard.move.no_places": "No storage place has that name.",
  "admin.wizard.move.places": "Storage places",
  "admin.wizard.move.into_itself": "A box can't go inside itself: {names}. Choose another place.",
  "admin.wizard.move.box_into_itself": "A box can't go inside itself.",
  "admin.wizard.move.box_gone": "That box is no longer in storage.",
  "admin.wizard.move.reason": "Why is it moving?",
  "admin.wizard.move.back_by": "Back by (optional)",
  "admin.wizard.move.moved_on": "Moved on",
  "admin.wizard.move.position": "Folder, drawer or slot",
  "admin.wizard.move.note": "Note on the move",
  "admin.wizard.move.authorised_by": "Authorised by",
  "admin.wizard.move.authorised_help":
    "Who said it may move. Kept with each item's move, not with a box's.",
  "admin.wizard.move.nothing_to_move": "Say what is moving and where it goes first.",
  "admin.wizard.move.some_refused":
    "These weren't moved. Nothing else needs doing for the ones that were: move these on their own once the problem is fixed.",
  "admin.wizard.move.refused_list": "Not moved",
  "admin.accessions.catalog_picker.open": "Open {title} in a new tab",
  "admin.accessions.catalog_picker.type_a_name_or_title_to": "Type a name or title to search for.",
  "admin.accessions.catalog_picker.searching": "Searching…",
  "admin.accessions.catalog_picker.nothing_found_for_value": "Nothing found for “{value}”.",
  "admin.accessions.catalog_picker.shown_number_found_for_value":
    "{shown, number} found for “{value}”.",
  "admin.accessions.catalog_picker.the_search_didn_t_work_problem":
    "The search didn't work. {problem}",
  "admin.accessions.catalog_picker.results_props": "Results: {props}",
  "admin.accessions.catalog_picker.chose_title": "Chose “{title}”.",
  "admin.accessions.model.gift": "Gift",
  "admin.accessions.model.purchase": "Purchase",
  "admin.accessions.model.bequest": "Bequest",
  "admin.accessions.model.transfer": "Transfer",
  "admin.accessions.model.field_collection": "Field collection",
  "admin.accessions.model.found_in_the_collection": "Found in the collection",
  "admin.accessions.model.other": "Other",
  "admin.accessions.model.deed_missing": "Deed missing",
  "admin.accessions.model.sent_for_signature": "Sent for signature",
  "admin.accessions.model.signed": "Signed",
  "admin.accessions.model.not_needed": "Not needed",
  "admin.accessions.mark_deed.someone_else_saved_this_accession_since":
    "Someone else saved this accession since the list was read. Reload the list and try again.",
  "admin.accessions.mark_deed.this_accession_no_longer_exists_or":
    "This accession no longer exists, or you can't see it.",
  "admin.accessions.mark_deed.you_can_t_change_this_accession":
    "You can't change this accession: it needs the Donor relations role on its sites.",
  "admin.accessions.mark_deed.not_saved_problem": "Not saved. {problem}",
  "admin.accessions.mark_deed.mark_number_as_sent": "Mark {number} as sent",
  "admin.accessions.mark_deed.mark_number_as_signed": "Mark {number} as signed",
  "admin.accessions.printout_data.accession": "Accession",
  "admin.accessions.printout_data.received": "Received",
  "admin.accessions.printout_data.donor_or_source": "Donor or source",
  "admin.accessions.printout_data.method": "Method",
  "admin.accessions.printout_data.materials": "Materials",
  "admin.accessions.printout_data.deed_of_gift": "Deed of gift",
  "admin.accessions.printout_data.records": "Records",
  "admin.accessions.printout_data.deaccessioned": "Deaccessioned",
  "admin.accessions.printout_data.the_materials": "the materials",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank":
    "On behalf of {organizationName}, thank you for your generous gift of {what}",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank_2":
    "On behalf of {organizationName}, thank you for your part in the bequest of {what}",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank_3":
    "On behalf of {organizationName}, thank you for entrusting us with {what}",
  "admin.accessions.printout_data.received_on_received_text": "received on {receivedText}",
  "admin.accessions.printout_data.dear_source_agent": "Dear {sourceAgent},",
  "admin.accessions.printout_data.it_is_now_part_of_our":
    "It is now part of our collection as accession {number}.",
  "admin.accessions.printout_data.gifts_like_yours_keep_this_history":
    "Gifts like yours keep this history safe for the people who come after us.",
  "admin.accessions.printout_data.we_are_grateful_for_your_trust":
    "We are grateful for your trust and your generosity.",
  "admin.accessions.printout_data.with_thanks": "With thanks,",
  // Import a spreadsheet, step by step (T-186).
  "admin.sheet_wizard.offer": "Go step by step instead",
  "admin.sheet_wizard.handed_over":
    "Carried over from the step-by-step import, with {name}. Check it again before saving.",
  "admin.sheet_wizard.handed_over_no_file":
    "Carried over from the step-by-step import. Choose the spreadsheet to go on.",
  "admin.sheet_wizard.lead":
    "One question at a time, from a spreadsheet to records. Nothing is saved until you say so at the end.",
  "admin.sheet_wizard.unnamed": "A spreadsheet",
  "admin.sheet_wizard.save": "Import them",
  "admin.sheet_wizard.step.mode": "Are these new records, or changes to records already here?",
  "admin.sheet_wizard.why.mode":
    "New records are made as drafts and never touch one already here. Changes find each record by its ID number, and you see every change before it is saved.",
  "admin.sheet_wizard.step.template": "Which template describes them?",
  "admin.sheet_wizard.why.template": "The template decides which fields the columns can fill.",
  "admin.sheet_wizard.step.kind": "What is each row?",
  "admin.sheet_wizard.why.kind": "Every row in one spreadsheet is the same kind of record.",
  "admin.sheet_wizard.step.level": "At which level are they?",
  "admin.sheet_wizard.why.level":
    "An archival unit is a whole collection, a part of one, a folder or a single item.",
  "admin.sheet_wizard.step.file": "Which spreadsheet?",
  "admin.sheet_wizard.why.file":
    "One row for each record, with headings in the first row. Only the first sheet of an Excel workbook is read, and formulas are never run.",
  "admin.sheet_wizard.step.columns": "What does each column hold?",
  "admin.sheet_wizard.why.columns":
    "Columns whose heading names a field are matched already. Match the others, or leave them skipped.",
  "admin.sheet_wizard.step.boxes": "Where are the boxes?",
  "admin.sheet_wizard.why.boxes":
    "A column names boxes or folders. Boxes that aren't in storage yet are made in this place.",
  "admin.sheet_wizard.step.names": "Who and what do these names mean?",
  "admin.sheet_wizard.why.names":
    "Matching a name to the record or term you already have keeps everything about it together.",
  "admin.sheet_wizard.step.preview": "Do the first records look right?",
  "admin.sheet_wizard.why.preview":
    "This is how they will look. If something is in the wrong place, go back and change its column.",
  "admin.sheet_wizard.step.check": "Is the spreadsheet ready?",
  "admin.sheet_wizard.why.check":
    "Every row was checked as if it were typed by hand. A row with a problem isn't imported until it is fixed.",
  "admin.sheet_wizard.step.changes": "Are these the right changes?",
  "admin.sheet_wizard.why.changes":
    "Clear the tick of any record you want left as it is. An empty cell changes nothing, and you can undo the import afterwards.",
  "admin.sheet_wizard.file_first": "Choose the spreadsheet first.",
  "admin.sheet_wizard.earlier_first":
    "Answer the earlier questions first: whether the records are new, and which template describes them.",
  "admin.sheet_wizard.choose_again":
    "The spreadsheet itself isn't kept with an unfinished import. Choose {name} again to go on: your other answers are still here.",
  "admin.sheet_wizard.using": "Using {name}.",
  "admin.sheet_wizard.another_file": "Choose another file",
  "admin.sheet_wizard.corrected_file": "Fixed it? Choose the corrected spreadsheet",
  "admin.sheet_wizard.reading": "Reading the spreadsheet…",
  "admin.sheet_wizard.rows_read":
    "{count, plural, one {# row to import.} other {# rows to import.}}",
  "admin.sheet_wizard.title_needed":
    "Say which column holds the title: every new record needs one.",
  "admin.sheet_wizard.number_needed":
    "Say which column holds the ID number: it finds the record each row changes.",
  "admin.sheet_wizard.samples": "Holds: {samples}",
  "admin.sheet_wizard.column_empty": "This column is empty.",
  "admin.sheet_wizard.guess": "This looks like {label}.",
  "admin.sheet_wizard.guess_use": "Use it",
  "admin.sheet_wizard.guess_use_named": "Use it: {label} for {heading}",
  "admin.sheet_wizard.columns_used": "{filled, number} of {total, number} columns used",
  "admin.sheet_wizard.checking": "Checking every row…",
  "admin.sheet_wizard.check_again": "Check again",
  "admin.sheet_wizard.preview_none":
    "No row can be made into a record yet. The next step says why.",
  "admin.sheet_wizard.preview_count": "The first {shown, number} of {total, number} new records.",
  "admin.sheet_wizard.preview_files": "Files",
  "admin.sheet_wizard.preview_position": "Position on a map",
  "admin.sheet_wizard.no_problems": "No problems found.",
  "admin.sheet_wizard.too_many":
    "One import makes at most {most, number} records. Split the spreadsheet into smaller ones and import each.",
  "admin.sheet_wizard.place_needed": "Say where the boxes are first: go back to that question.",
  "admin.sheet_wizard.problems": "What to fix in the spreadsheet",
  "admin.sheet_wizard.more_problems":
    "{count, plural, one {And # more problem.} other {And # more problems.}}",
  "admin.sheet_wizard.rows": "Rows {rows}",
  "admin.sheet_wizard.rows_more": "Rows {rows} and {more, number} more",
  "admin.sheet_wizard.where": "{rows}, column “{column}”",
  "admin.sheet_wizard.skip_refused":
    "{refused, plural, one {Leave out the row with a problem} other {Leave out the # rows with problems}} and import the other {create, number}",
  "admin.sheet_wizard.fix.title": "Type a title in this row, or delete the row.",
  "admin.sheet_wizard.fix.number": "Correct the ID number in this row.",
  "admin.sheet_wizard.fix.files": "Correct the file names, with | between them.",
  "admin.sheet_wizard.fix.position":
    "Write the latitude and longitude as numbers, such as 29.46 and -95.05.",
  "admin.sheet_wizard.fix.box": "Correct the box or folder, or skip that column.",
  "admin.sheet_wizard.fix.no_column": "Add a column for {label}, or match one to it.",
  "admin.sheet_wizard.fix.list": "Use one of: {choices}.",
  "admin.sheet_wizard.fix.date":
    "Write dates as 1923, 1923-05 or 1923-05-14, and an approximate year as 1923~.",
  "admin.sheet_wizard.fix.name":
    "Go back to the names question and say what it means, or correct the cell.",
  "admin.sheet_wizard.fix.cell": "Correct the cell.",
  "admin.sheet_wizard.check_done":
    "{create, plural, one {# new draft} other {# new drafts}}{refused, plural, =0 {} one {, leaving out # row} other {, leaving out # rows}}",
  "admin.sheet_wizard.changes_done":
    "{count, plural, one {Changes to # record} other {Changes to # records}}",
  "admin.sheet_wizard.new_records": "{count, plural, one {# new draft} other {# new drafts}}",
  "admin.sheet_wizard.changed_records":
    "{count, plural, one {changes to # record} other {changes to # records}}",
  "admin.sheet_wizard.none_saved": "Nothing was saved. {problem}",
  "admin.sheet_wizard.look_again":
    "Something changed since the check. Look at the check again with Edit, then import.",
  "admin.sheet_wizard.stopped":
    "The import stopped part of the way. {problem} What was saved is listed here and can be undone; import the spreadsheet again for the rest.",
  "admin.sheet_wizard.see_records": "See the records",
  "admin.sheet_wizard.names.answer":
    "{total, plural, one {# name} other {# names}}, {open, plural, =0 {all settled} one {# still to match} other {# still to match}}",
  "admin.sheet_wizard.names.open_note": "Rows with a name still to match can't be imported.",
  "admin.sheet_wizard.names.cut":
    "This spreadsheet has more names than are matched at once. Split it into smaller ones to match them all.",
  "admin.sheet_wizard.names.looking": "Looking the names up…",
  "admin.sheet_wizard.names.look_again": "Look the names up again",
  "admin.sheet_wizard.names.add_person":
    "Add a person or organization who isn't in the catalog (opens a new tab)",
  "admin.sheet_wizard.names.matched":
    "{count, plural, one {# name matched} other {# names matched}}",
  "admin.sheet_wizard.names.means": "means {label}.",
  "admin.sheet_wizard.names.left_out": "left out of the records.",
  "admin.sheet_wizard.names.new.controlled_term":
    "not used here yet, so it becomes a term of your own.",
  "admin.sheet_wizard.names.new.place": "not a place record, so only its name is kept.",
  "admin.sheet_wizard.names.none.controlled_term":
    "not a term used here, and this field needs one from its list.",
  "admin.sheet_wizard.names.none.record_link": "no record here has this name.",
  "admin.sheet_wizard.names.several.record_link": "more than one record has this name.",
  "admin.sheet_wizard.names.use": "Use “{label}”",
  "admin.sheet_wizard.names.use_for": "Use “{label}” for {name}",
  "admin.sheet_wizard.names.find": "Find the record",
  "admin.sheet_wizard.names.find_named": "Find the record: {name}",
  "admin.sheet_wizard.names.find_term": "Find a term",
  "admin.sheet_wizard.names.find_term_named": "Find a term: {name}",
  "admin.sheet_wizard.names.search": "Find the record “{name}” means",
  "admin.sheet_wizard.names.verb": "Choose",
  "admin.sheet_wizard.names.leave_out": "Leave it out",
  "admin.sheet_wizard.names.leave_out_named": "Leave it out: {name}",
  "admin.sheet_wizard.names.take_back": "Change",
  "admin.sheet_wizard.names.take_back_named": "Change: {name}",
  "admin.wizard.deaccession.title": "Deaccession an item",
  "admin.wizard.deaccession.lead":
    "Take items out of the collection the way museum standards expect: what, why, the donor, the approval, how it leaves and when it is done. Nothing is deleted, and every step is kept.",
  "admin.wizard.deaccession.chosen": "Leaving the collection",
  "admin.wizard.deaccession.find": "Find an item in the catalog",
  "admin.wizard.deaccession.reason": "Why is it leaving?",
  "admin.wizard.deaccession.case": "The case for it",
  "admin.wizard.deaccession.notice": "Should the donor be told?",
  "admin.wizard.deaccession.notified_on": "Told on",
  "admin.wizard.deaccession.approved": "Has it been approved?",
  "admin.wizard.deaccession.decided_on": "The day the board decided",
  "admin.wizard.deaccession.minute": "Minute or resolution",
  "admin.wizard.deaccession.minute_help":
    "Where the decision is written down, like “Minutes 2026-11, item 4”.",
  "admin.wizard.deaccession.reviewed":
    "I have read the deed of gift's restrictions for these items (or there are none)",
  "admin.wizard.deaccession.disposal_later":
    "This is kept with the answers and recorded on its page once someone approves it; the wizard records it now only with the board's decision.",
  "admin.wizard.deaccession.method": "How will it leave?",
  "admin.wizard.deaccession.recipient": "Who receives it",
  "admin.wizard.deaccession.disposed_on": "The day it left",
  "admin.wizard.deaccession.disposal_note": "Note on the disposal",
  "admin.wizard.deaccession.finished": "Is it finished?",
  "admin.wizard.deaccession.number": "Deaccession number",
  "admin.wizard.deaccession.check_loan": "{title} is on an agreed loan: close the loan first.",
  "admin.wizard.deaccession.check_exhibition":
    "{title} is in a planned or installed exhibition: take it off first.",
  "admin.wizard.deaccession.check_deed":
    "{title}'s deed of gift has restrictions: someone who may read deeds reads them before approving.",
  "admin.wizard.deaccession.check_published":
    "{title} is published: withdraw it from the public sites before completing.",
  "admin.wizard.deaccession.check_parts":
    "Records filed under these, or scans of them, are published or waiting for review: name, withdraw or move them first.",
  "admin.wizard.deaccession.checks": "What approval and completion will look at",
  "admin.wizard.deaccession.checks_found": "Before it can go further:",
  "admin.wizard.deaccession.checks_clear":
    "Nothing stands in the way: no agreed loan, open exhibition, deed restriction or published record.",
  "admin.wizard.deaccession.step_refused":
    "It was saved, but the next step wasn't taken: {problem} Finish it on its page.",
  "admin.wizard.deaccession.done_approved": "The board's approval is recorded.",
  "admin.wizard.deaccession.done_disposal": "The disposal is recorded.",
  "admin.wizard.deaccession.done_completed": "It is completed.",
  "admin.wizard.model.dates_let_people_find_it_by":
    "Dates let people find it by period, and an approximate date in words is better than none.",
  "admin.wizard.model.a_few_sentences_here_are_what":
    "A few sentences here are what most people read first.",
  "admin.wizard.model.linking_to_the_record_of_a":
    "Linking to the record of a person, place or thing keeps every mention of it together.",
  "admin.wizard.model.a_term_from_a_shared_list":
    "A term from a shared list lets people find everything on the same subject.",
  "admin.wizard.model.it_helps_others_find_and_understand":
    "It helps others find and understand the record.",
  "admin.wizard.drafts.untitled": "Untitled",
  "admin.wizard.registry.import_a_spreadsheet": "Import a spreadsheet",
  "admin.wizard.registry.add_a_person": "Add a person",
  "admin.wizard.registry.catalog_an_item": "Catalog an item",
  "admin.wizard.registry.lend_an_item": "Lend an item",
  "admin.wizard.registry.send_out_a_loan": "Send out a loan",
  "admin.wizard.registry.return_a_loan": "Return a loan",
  "admin.wizard.registry.borrow_an_item": "Borrow an item",
  "admin.wizard.registry.receive_borrowed_items": "Receive borrowed items",
  "admin.wizard.registry.file_records_that_need_sorting": "File records that need sorting",
  "admin.wizard.registry.object_entry": "Object entry",
  "admin.wizard.registry.object_exit": "Object exit",
  "admin.wizard.registry.move_objects": "Move objects",
  "admin.wizard.registry.deaccession_an_item": "Deaccession an item",
  "admin.wizard.registry.log_a_donation": "Log a donation",
  "admin.wizard.registry.get_a_deed_of_gift_signed": "Get a deed of gift signed",
  "admin.wizard.registry.make_a_deed_of_gift_form": "Make a deed of gift form",
  "admin.wizard.registry.add_a_team_member": "Add a team member",
  "admin.wizard.item_files.untitled_file": "Untitled file",
  "admin.wizard.add_item.what_the_item_shows_and_when":
    'What the item shows and when helps people find it. Words like "about 1920" are fine.',
  "admin.wizard.add_item.linking_to_the_person_or_organization":
    "Linking to the person or organization keeps every mention of them together.",
  "admin.wizard.add_item.where_it_came_from_is_the":
    "Where it came from is the start of its history, and what a donor was promised.",
  "admin.wizard.add_item.a_box_and_shelf_are_how":
    "A box and shelf are how the next person finds it again.",
  "admin.wizard.add_item.rights_decide_who_may_see_it":
    "Rights decide who may see it and use it, and whether it can be published.",
  "admin.wizard.add_item.it_decides_which_questions_are_asked":
    "It decides which questions are asked and how the item is listed.",
  "admin.wizard.add_item.what_is_it_called": "What is it called?",
  "admin.wizard.add_item.a_short_title_in_your_own":
    "A short title in your own words; you can improve it later. It is public once the record is published.",
  "admin.wizard.add_item.a_new_item": "A new item",
  "admin.wizard.add_item.save_and_catalog_another": "Save and catalog another",
  "admin.wizard.add_loan.good": "Good",
  "admin.wizard.add_loan.fair": "Fair",
  "admin.wizard.add_loan.needs_conservation_not_fit_to_travel":
    "Needs conservation (not fit to travel)",
  "admin.wizard.add_loan.who_is_borrowing_it": "Who is borrowing it?",
  "admin.wizard.add_loan.the_borrower_is_a_person_or":
    "The borrower is a person or organization already in the catalog; add them with Add a person first if they aren't.",
  "admin.wizard.add_loan.why_is_it_being_borrowed": "Why is it being borrowed?",
  "admin.wizard.add_loan.an_exhibit_research_or_a_photograph":
    "An exhibit, research or a photograph: it is on the loan agreement and the record's history.",
  "admin.wizard.add_loan.from_when_until_when": "From when until when?",
  "admin.wizard.add_loan.the_loan_is_overdue_when_the":
    "The loan is overdue when the end date passes and an item hasn't come back.",
  "admin.wizard.add_loan.which_items_are_going": "Which items are going?",
  "admin.wizard.add_loan.each_item_gets_its_own_return":
    "Each item gets its own return and condition check on the loan.",
  "admin.wizard.add_loan.what_condition_is_it_in_before":
    "What condition is it in before it leaves?",
  "admin.wizard.add_loan.a_condition_check_made_now_is":
    "A condition check made now is what the return is compared with. It is recorded on every item going out.",
  "admin.wizard.add_loan.what_is_it_worth_and_who": "What is it worth, and who insures it?",
  "admin.wizard.add_loan.the_value_is_for_the_insurance":
    "The value is for the insurance and the loan agreement. It is never shown publicly.",
  "admin.wizard.add_loan.are_there_conditions_of_the_loan": "Are there conditions of the loan?",
  "admin.wizard.add_loan.handling_display_lighting_or_credit_lines":
    "Handling, display, lighting or credit lines the borrower must follow.",
  "admin.wizard.add_loan.what_is_the_loan_s_number": "What is the loan's number?",
  "admin.wizard.add_loan.your_own_reference_like_2026_l":
    "Your own reference, like 2026-L-014; no two loans out share one.",
  "admin.wizard.add_loan.begin_on_to_end_on": "{beginOn} to {endOn}",
  "admin.wizard.add_loan.find_checked_by_checked_by": "{find}, checked by {checkedBy}",
  "admin.wizard.add_loan.a_new_loan": "A new loan",
  "admin.wizard.add_loan.choose": "Choose",
  "admin.wizard.add_loan.take_title_off_the_loan": "Take {title} off the loan",
  "admin.wizard.add_loan.add": "Add",
  "admin.wizard.add_loan.loan_number": "Loan {number}",
  "admin.wizard.add_loan.loan_number_2": "loan {number}",
  "admin.wizard.add_loan.a_loan_request_n_condition_checks":
    "a loan request. {failed, plural, one {# condition check wasn't} other {# condition checks weren't}} saved: record {failed, plural, one {it} other {them}} on the item",
  "admin.wizard.add_loan.a_loan_request": "a loan request",
  "admin.wizard.add_loan.save_the_loan_request": "Save the loan request",
  "admin.wizard.object_movement.an_enquiry": "An enquiry",
  "admin.wizard.object_movement.to_be_identified": "To be identified",
  "admin.wizard.object_movement.offered_as_a_gift": "Offered as a gift",
  "admin.wizard.object_movement.offered_for_sale": "Offered for sale",
  "admin.wizard.object_movement.a_deposit_for_a_while": "A deposit for a while",
  "admin.wizard.object_movement.a_loan_in": "A loan in",
  "admin.wizard.object_movement.a_commission": "A commission",
  "admin.wizard.object_movement.found_in_the_collection": "Found in the collection",
  "admin.wizard.object_movement.something_else": "Something else",
  "admin.wizard.object_movement.brought_in_person": "Brought in person",
  "admin.wizard.object_movement.by_post": "By post",
  "admin.wizard.object_movement.by_courier": "By courier",
  "admin.wizard.object_movement.collected_by_staff": "Collected by staff",
  "admin.wizard.object_movement.found": "Found",
  "admin.wizard.object_movement.going_back_to_its_owner": "Going back to its owner",
  "admin.wizard.object_movement.transferred_to_another_place_for_good":
    "Transferred to another place for good",
  "admin.wizard.object_movement.disposal": "Disposal",
  "admin.wizard.object_movement.sold": "Sold",
  "admin.wizard.object_movement.to_conservation_off_site_it_comes":
    "To conservation, off site (it comes back)",
  "admin.wizard.object_movement.for_photography_it_comes_back": "For photography (it comes back)",
  "admin.wizard.object_movement.for_research_it_comes_back": "For research (it comes back)",
  "admin.wizard.object_movement.something_else_it_comes_back": "Something else (it comes back)",
  "admin.wizard.object_movement.add": "Add",
  "admin.wizard.object_movement.found_checked_by_checked_by_n":
    "{found}, checked by {checkedBy} ({n, plural, one {# catalogued item} other {# catalogued items}})",
  "admin.wizard.object_movement.n_condition_checks_weren_t_saved":
    "{failed, plural, one {# condition check wasn't} other {# condition checks weren't}} saved: record {failed, plural, one {it} other {them}} on the item",
  "admin.wizard.object_movement.choose": "Choose",
  "admin.wizard.object_movement.whose_is_it": "Whose is it?",
  "admin.wizard.object_movement.the_owner_gets_the_receipt_and":
    "The owner gets the receipt and is who it goes back to. They are a person or organization in the catalog.",
  "admin.wizard.object_movement.spectrum_5_1_object_entry": "Spectrum 5.1 object entry",
  "admin.wizard.object_movement.why_has_it_come_in": "Why has it come in?",
  "admin.wizard.object_movement.an_enquiry_a_possible_gift_a":
    "An enquiry, a possible gift, a deposit or a loan each leads somewhere different, and the reason is on the receipt.",
  "admin.wizard.object_movement.when_and_how_did_it_arrive": "When and how did it arrive?",
  "admin.wizard.object_movement.the_day_it_came_starts_its":
    "The day it came starts its history here. If it is going back, the day it is due back is what the reminders use.",
  "admin.wizard.object_movement.what_came_in": "What came in?",
  "admin.wizard.object_movement.a_line_for_each_thing_or":
    "A line for each thing or group, with how it looked on arrival: it is what the owner agrees to on the receipt. Something already catalogued can be found and added.",
  "admin.wizard.object_movement.was_its_condition_checked_as_it":
    "Was its condition checked as it came in?",
  "admin.wizard.object_movement.a_condition_check_now_is_what":
    "A condition check now is what later checks are compared with. It is recorded on each catalogued item; the lines that aren't catalogued keep the condition written on them.",
  "admin.wizard.object_movement.has_the_owner_accepted_the_receipt":
    "Has the owner accepted the receipt?",
  "admin.wizard.object_movement.the_day_they_accepted_it_when":
    "The day they accepted it, when they have. Leave it and give them the receipt from the intake's page.",
  "admin.wizard.object_movement.anything_the_owner_said_about_it":
    "Anything the owner said about it?",
  "admin.wizard.object_movement.what_they_told_you_about_where":
    "What they told you about where it came from or what it is, kept with the entry.",
  "admin.wizard.object_movement.what_is_the_entry_number": "What is the entry number?",
  "admin.wizard.object_movement.your_own_number_like_2026_e":
    "Your own number, like 2026-E-3; no two entries share one.",
  "admin.wizard.object_movement.due_back_return_by": "due back {returnBy}",
  "admin.wizard.object_movement.accepted_receipt_on": "Accepted {receiptOn}",
  "admin.wizard.object_movement.a_new_entry": "A new entry",
  "admin.wizard.object_movement.intake_number": "Intake {number}",
  "admin.wizard.object_movement.object_entry_number": "Object entry {number}",
  "admin.wizard.object_movement.entry_number": "entry {number}",
  "admin.wizard.object_movement.an_intake_its_receipt_is_on":
    "an intake. Its receipt is on its page, for the owner to accept{failed}",
  "admin.wizard.object_movement.an_intake": "an intake",
  "admin.wizard.object_movement.save_the_entry": "Save the entry",
  "admin.wizard.object_movement.why_is_it_leaving": "Why is it leaving?",
  "admin.wizard.object_movement.for_good_back_to_its_owner":
    "For good (back to its owner, transferred, disposed of, sold) or for a while (conservation, photography, research). The reason decides what has to be checked.",
  "admin.wizard.object_movement.spectrum_5_1_object_exit": "Spectrum 5.1 object exit",
  "admin.wizard.object_movement.who_is_taking_it": "Who is taking it?",
  "admin.wizard.object_movement.the_person_or_organization_that_receives":
    "The person or organization that receives it and signs the receipt. Not needed for a disposal.",
  "admin.wizard.object_movement.what_is_leaving": "What is leaving?",
  "admin.wizard.object_movement.pick_each_item_from_the_catalog":
    "Pick each item from the catalog so its location moves with it, or describe what isn't catalogued, with its condition as it leaves.",
  "admin.wizard.object_movement.was_its_condition_checked_before_it":
    "Was its condition checked before it leaves?",
  "admin.wizard.object_movement.a_condition_check_made_now_is":
    "A condition check made now is what it is compared with if it comes back, or the record of how it left. It is recorded on each catalogued item.",
  "admin.wizard.object_movement.when_does_it_leave_and_when":
    "When does it leave, and when is it due back?",
  "admin.wizard.object_movement.the_day_it_is_planned_to":
    "The day it is planned to leave. For something that comes back, the day it is due back is what the reminders use.",
  "admin.wizard.object_movement.who_has_authorised_it": "Who has authorised it?",
  "admin.wizard.object_movement.someone_with_the_authority_to_let":
    "Someone with the authority to let it go: the name, and the day they said yes. It must be filled in before the exit is marked as done.",
  "admin.wizard.object_movement.anything_to_note": "Anything to note?",
  "admin.wizard.object_movement.how_it_is_being_packed_or":
    "How it is being packed or carried, or anything the recipient should know.",
  "admin.wizard.object_movement.what_is_the_exit_number": "What is the exit number?",
  "admin.wizard.object_movement.your_own_number_like_2026_x":
    "Your own number, like 2026-X-3; no two exits share one.",
  "admin.wizard.object_movement.on_authorised_on": "on {authorisedOn}",
  "admin.wizard.object_movement.a_new_exit": "A new exit",
  "admin.wizard.object_movement.exit_number": "Exit {number}",
  "admin.wizard.object_movement.object_exit_number": "Object exit {number}",
  "admin.wizard.object_movement.exit_number_2": "exit {number}",
  "admin.wizard.object_movement.a_planned_exit_mark_it_done":
    "a planned exit. Mark it done on its page when the items have left{failed}",
  "admin.wizard.object_movement.a_planned_exit": "a planned exit",
  "admin.wizard.object_movement.save_the_exit": "Save the exit",
  "admin.wizard.guided_move.a_new_permanent_home": "A new permanent home",
  "admin.wizard.guided_move.housed_for_the_first_time": "Housed for the first time",
  "admin.wizard.guided_move.back_to_its_usual_place": "Back to its usual place",
  "admin.wizard.guided_move.found_here_correcting_where_it_is":
    "Found here: correcting where it is",
  "admin.wizard.guided_move.to_an_exhibition_it_comes_back": "To an exhibition (it comes back)",
  "admin.wizard.guided_move.to_conservation_it_comes_back": "To conservation (it comes back)",
  "admin.wizard.guided_move.to_be_scanned_or_photographed_it":
    "To be scanned or photographed (it comes back)",
  "admin.wizard.guided_move.for_research_it_comes_back": "For research (it comes back)",
  "admin.wizard.guided_move.something_else_it_comes_back": "Something else (it comes back)",
  "admin.wizard.guided_move.what_is_moving": "What is moving?",
  "admin.wizard.guided_move.scan_the_barcode_of_each_box":
    "Scan the barcode of each box or the number of each item, or find them in the catalog. A box moves with everything in it.",
  "admin.wizard.guided_move.spectrum_5_1_location_and_movement":
    "Spectrum 5.1 location and movement control",
  "admin.wizard.guided_move.where_is_it_going": "Where is it going?",
  "admin.wizard.guided_move.scan_the_barcode_of_the_box":
    "Scan the barcode of the box, shelf or room it goes to, or pick it from your storage places.",
  "admin.wizard.guided_move.why_is_it_moving": "Why is it moving?",
  "admin.wizard.guided_move.a_new_home_changes_where_it":
    "A new home changes where it normally lives; a trip to an exhibition or conservation doesn't, and can say when it comes back.",
  "admin.wizard.guided_move.when_does_it_move": "When does it move?",
  "admin.wizard.guided_move.the_day_it_moved_starts_its":
    "The day it moved starts its time in the new place. Leave it as today if it is moving now.",
  "admin.wizard.guided_move.where_in_the_new_place_does": "Where in the new place does it sit?",
  "admin.wizard.guided_move.a_folder_a_drawer_or_a":
    "A folder, a drawer or a slot, so the next person finds it without searching. Not used for boxes: their contents keep their places.",
  "admin.wizard.guided_move.anything_to_note_about_the_move": "Anything to note about the move?",
  "admin.wizard.guided_move.who_moved_it_how_it_was":
    "Who authorised it, who moved it, how it was packed, or why, kept with each item's move.",
  "admin.wizard.guided_move.name_a_box_with_everything_in": "{name} (a box, with everything in it)",
  "admin.wizard.guided_move.back_by_return_on": "back by {returnOn}",
  "admin.wizard.guided_move.today": "Today",
  "admin.wizard.guided_move.add": "Add",
  "admin.wizard.guided_move.a_move": "A move",
  "admin.wizard.guided_move.moving_number_to_to_label": "{moving, number} to {toLabel}",
  "admin.wizard.guided_move.n_things_to_to_label":
    "{n, plural, one {# thing} other {# things}} to {toLabel}",
  "admin.wizard.guided_move.though_refused_number_couldn_t_be":
    "though {refused, number} couldn't be moved",
  "admin.wizard.guided_move.a_move_what": "a move{what}",
  "admin.wizard.guided_move.a_move_2": "a move",
  "admin.wizard.guided_move.move_them": "Move them",
  "admin.wizard.guided_deaccession.no_there_is_no_donor_to":
    "No: there is no donor to tell, or they needn't be",
  "admin.wizard.guided_deaccession.yes_but_they_haven_t_been":
    "Yes, but they haven't been told yet",
  "admin.wizard.guided_deaccession.yes_and_they_have_been_told": "Yes, and they have been told",
  "admin.wizard.guided_deaccession.not_yet_someone_else_approves_it":
    "Not yet: someone else approves it on its page",
  "admin.wizard.guided_deaccession.the_board_or_governing_body_has":
    "The board (or governing body) has decided",
  "admin.wizard.guided_deaccession.what_is_leaving_the_collection":
    "What is leaving the collection?",
  "admin.wizard.guided_deaccession.find_each_catalogued_item_nothing_is":
    "Find each catalogued item. Nothing is deleted: each record stays, marked as deaccessioned, with the whole file kept.",
  "admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal":
    "Spectrum 5.1 deaccessioning and disposal",
  "admin.wizard.guided_deaccession.why_is_it_leaving": "Why is it leaving?",
  "admin.wizard.guided_deaccession.the_reason_and_a_few_sentences":
    "The reason, and a few sentences making the case, are what the person or board approving it reads.",
  "admin.wizard.guided_deaccession.should_the_donor_be_told": "Should the donor be told?",
  "admin.wizard.guided_deaccession.many_deeds_and_donors_expect_to":
    "Many deeds and donors expect to hear before a gift leaves. It must be done, or not needed, before the deaccession is completed.",
  "admin.wizard.guided_deaccession.has_it_been_approved": "Has it been approved?",
  "admin.wizard.guided_deaccession.someone_other_than_you_approves_it":
    "Someone other than you approves it on its page; or, if the board has already decided, record its decision here with the meeting's day and minute.",
  "admin.wizard.guided_deaccession.how_will_it_leave": "How will it leave?",
  "admin.wizard.guided_deaccession.transfer_return_sale_or_destruction_who":
    "Transfer, return, sale or destruction, who receives it and the day it left. It is recorded once the deaccession is approved.",
  "admin.wizard.guided_deaccession.is_it_finished": "Is it finished?",
  "admin.wizard.guided_deaccession.completing_it_says_the_items_have":
    "Completing it says the items have gone. Only when it is approved, the disposal is recorded and the donor told (or needn't be); published records must be withdrawn first.",
  "admin.wizard.guided_deaccession.what_is_the_deaccession_number":
    "What is the deaccession number?",
  "admin.wizard.guided_deaccession.your_own_reference_like_2026_d":
    "Your own reference, like 2026-D-1; no two deaccessions share one.",
  "admin.wizard.guided_deaccession.the_deed_s_restrictions_were_read":
    "the deed's restrictions were read",
  "admin.wizard.guided_deaccession.the_board_decided_on_decided_on":
    "The board decided on {decidedOn} ({minute}){what}",
  "admin.wizard.guided_deaccession.someone_else_approves_it_on_its":
    "Someone else approves it on its page",
  "admin.wizard.guided_deaccession.to_recipient": "to {recipient}",
  "admin.wizard.guided_deaccession.on_disposed_on": "on {disposedOn}",
  "admin.wizard.guided_deaccession.yes_complete_it_now": "Yes, complete it now",
  "admin.wizard.guided_deaccession.not_yet": "Not yet",
  "admin.wizard.guided_deaccession.a_deaccession": "A deaccession",
  "admin.wizard.guided_deaccession.add": "Add",
  "admin.wizard.guided_deaccession.yes_the_items_have_gone_complete":
    "Yes, the items have gone: complete it",
  "admin.wizard.guided_deaccession.deaccession_number": "Deaccession {number}",
  "admin.wizard.guided_deaccession.a_proposed_deaccession_for_someone_else":
    "a proposed deaccession, for someone else to approve on its page",
  "admin.wizard.guided_deaccession.an_approved_deaccession": "an approved deaccession",
  "admin.wizard.guided_deaccession.a_completed_deaccession": "a completed deaccession",
  "admin.wizard.guided_deaccession.deaccession_number_2": "deaccession {number}",
  "admin.wizard.guided_deaccession.a_proposed_deaccession": "a proposed deaccession",
  "admin.wizard.guided_deaccession.save_the_deaccession": "Save the deaccession",
  "admin.wizard.add_donation.a_gift_to_the_collection": "A gift to the collection",
  "admin.wizard.add_donation.a_loan_for_study_it_goes": "A loan for study (it goes back)",
  "admin.wizard.add_donation.not_decided_yet": "Not decided yet",
  "admin.wizard.add_donation.who_brought_it": "Who brought it?",
  "admin.wizard.add_donation.the_donor_is_a_person_or":
    "The donor is a person or organization already in the catalog; add them with Add a person first if they aren't.",
  "admin.wizard.add_donation.what_did_they_bring": "What did they bring?",
  "admin.wizard.add_donation.a_line_for_each_thing_or":
    "A line for each thing or group, such as 2 tin lanterns or a box of letters. Photos of a gift come a step later.",
  "admin.wizard.add_donation.is_it_a_gift_a_loan":
    "Is it a gift, a loan for study, or not decided?",
  "admin.wizard.add_donation.a_gift_becomes_an_accession_a":
    "A gift becomes an accession. A loan for study and an offer you haven't decided on start an intake with a receipt, so the owner has paper either way.",
  "admin.wizard.add_donation.spectrum_5_1_object_entry_and":
    "Spectrum 5.1 object entry and acquisition",
  "admin.wizard.add_donation.any_photos_of_it": "Any photos of it?",
  "admin.wizard.add_donation.take_them_on_this_phone_or":
    "Take them on this phone or choose them. They are attached to the accession, where only staff see them, so what came is on record before it is catalogued.",
  "admin.wizard.add_donation.when_did_it_arrive": "When did it arrive?",
  "admin.wizard.add_donation.the_day_it_came_is_the":
    "The day it came is the start of its history. For something to go back or still undecided, the day it must go back or be decided by is what the reminders use.",
  "admin.wizard.add_donation.did_the_donor_ask_for_any": "Did the donor ask for any restrictions?",
  "admin.wizard.add_donation.closed_for_a_time_no_photography":
    "Closed for a time, no photography, family only: written down now it can be kept to later.",
  "admin.wizard.add_donation.what_is_its_number": "What is its number?",
  "admin.wizard.add_donation.your_own_number_like_2026_014":
    "Your own number, like 2026.014 for an accession or 2026-E-3 for an intake; no two share one.",
  "admin.wizard.add_donation.does_a_deed_of_gift_still": "Does a deed of gift still need signing?",
  "admin.wizard.add_donation.a_gift_without_a_signed_deed":
    "A gift without a signed deed holds its records back from the public until one is signed or you say none is needed.",
  "admin.wizard.add_donation.a_loan_for_study": "A loan for study.",
  "admin.wizard.add_donation.offered_not_yet_decided": "Offered; not yet decided.",
  "admin.wizard.add_donation.asked_by_the_donor_restrictions": "Asked by the donor: {restrictions}",
  "admin.wizard.add_donation.decide_by_by_on": "Decide by {byOn}.",
  "admin.wizard.add_donation.goes_back": "goes back",
  "admin.wizard.add_donation.decide": "decide",
  "admin.wizard.add_donation.received_on_what_by_by_on": "{receivedOn}; {what} by {byOn}",
  "admin.wizard.add_donation.none_needed": "None needed",
  "admin.wizard.add_donation.to_be_signed": "To be signed",
  "admin.wizard.add_donation.n_photos": "{n, plural, one {# photo} other {# photos}}",
  "admin.wizard.add_donation.a_new_donation": "A new donation",
  "admin.wizard.add_donation.choose": "Choose",
  "admin.wizard.add_donation.yes_a_deed_is_to_be": "Yes, a deed is to be signed",
  "admin.wizard.add_donation.no_deed_is_needed": "No deed is needed",
  "admin.wizard.add_donation.accession_number": "Accession {number}",
  "admin.wizard.add_donation.intake_number": "Intake {number}",
  "admin.wizard.add_donation.accession_number_2": "accession {number}",
  "admin.wizard.add_donation.an_accession_its_deed_of_gift":
    "an accession. Its deed of gift is still to be signed",
  "admin.wizard.add_donation.an_accession": "an accession",
  "admin.wizard.add_donation.intake_number_2": "intake {number}",
  "admin.wizard.add_donation.an_intake_with_a_receipt_to":
    "an intake with a receipt to give the owner",
  "admin.wizard.add_donation.log_the_donation": "Log the donation",
  "admin.wizard.deed_of_gift.scan_a_qr_code_the_donor":
    "Scan a QR code: the donor signs on their own phone",
  "admin.wizard.deed_of_gift.email_the_donor_a_link": "Email the donor a link",
  "admin.wizard.deed_of_gift.sign_here_on_this_tablet": "Sign here on this tablet",
  "admin.wizard.deed_of_gift.print_it_sign_with_a_pen":
    "Print it: sign with a pen, then scan it back",
  "admin.wizard.deed_of_gift.which_accession_is_the_deed_for": "Which accession is the deed for?",
  "admin.wizard.deed_of_gift.the_deed_is_made_from_an":
    "The deed is made from an accession: the donor, the day it came and what came. If the gift isn't an accession yet, log the donation first.",
  "admin.wizard.deed_of_gift.which_deed_of_gift_form": "Which deed of gift form?",
  "admin.wizard.deed_of_gift.only_forms_your_organization_has_approved":
    "Only forms your organization has approved are offered, so the donor sees wording that has been checked.",
  "admin.wizard.deed_of_gift.does_the_deed_cover_the_right":
    "Does the deed cover the right things?",
  "admin.wizard.deed_of_gift.the_deed_lists_what_the_accession":
    "The deed lists what the accession says arrived. If something is wrong or missing, change it here: it is saved on the accession.",
  "admin.wizard.deed_of_gift.how_will_the_donor_sign": "How will the donor sign?",
  "admin.wizard.deed_of_gift.a_qr_code_an_emailed_link":
    "A QR code, an emailed link and the tablet all open the same one-time form that expires; a printed form is signed with a pen and scanned back.",
  "admin.wizard.deed_of_gift.as_the_accession_lists_them": "As the accession lists them",
  "admin.wizard.deed_of_gift.a_deed_of_gift": "A deed of gift",
  "admin.wizard.deed_of_gift.deed_for_accession_label": "Deed for {accessionLabel}",
  "admin.wizard.deed_of_gift.the_deed_for_accession_number": "the deed for accession {number}",
  "admin.wizard.deed_of_gift.a_printed_form_waiting_for_its": "a printed form waiting for its scan",
  "admin.wizard.deed_of_gift.a_link_emailed_to_the_donor": "a link, emailed to the donor",
  "admin.wizard.deed_of_gift.a_one_time_link": "a one-time link",
  "admin.wizard.deed_of_gift.send_the_deed": "Send the deed",
  "admin.wizard.add_deed_form.which_form_do_you_want_to": "Which form do you want to start from?",
  "admin.wizard.add_deed_form.a_starter_has_wording_the_attorney":
    "A starter has wording the attorney approved; a copy of one of your own keeps what you already settled. Either way it starts as a draft.",
  "admin.wizard.add_deed_form.who_keeps_the_copyright": "Who keeps the copyright?",
  "admin.wizard.add_deed_form.the_donor_can_give_you_the":
    "The donor can give you the copyright with the gift, or keep it and give you a license to copy, publish and share. The two starters have attorney-approved wording for each.",
  "admin.wizard.add_deed_form.what_should_the_form_be_called": "What should the form be called?",
  "admin.wizard.add_deed_form.staff_see_this_name_when_they":
    "Staff see this name when they choose a form for a gift.",
  "admin.wizard.add_deed_form.whose_name_goes_on_it": "Whose name goes on it?",
  "admin.wizard.add_deed_form.the_form_says_who_the_donor":
    "The form says who the donor is giving to. The name comes from your organization's settings, so change it there, not in the form.",
  "admin.wizard.add_deed_form.can_the_donor_ask_for_restrictions":
    "Can the donor ask for restrictions?",
  "admin.wizard.add_deed_form.some_donors_want_papers_closed_for":
    "Some donors want papers closed for a time. Leave the question out if your organization accepts only open gifts.",
  "admin.wizard.add_deed_form.does_the_donor_say_what_happens":
    "Does the donor say what happens to items you don't keep?",
  "admin.wizard.add_deed_form.return_them_offer_them_elsewhere_or":
    "Return them, offer them elsewhere, or dispose of them. It saves a conversation later.",
  "admin.wizard.add_deed_form.does_it_look_right": "Does it look right?",
  "admin.wizard.add_deed_form.this_is_the_form_as_it":
    "This is the form as it will be saved, on a donor's phone and as the printed page. It is saved as a draft, and the person allowed to approve deed wording approves it on its page.",
  "admin.wizard.add_deed_form.the_donor_gives_us_the_copyright":
    "The donor gives us the copyright with the gift",
  "admin.wizard.add_deed_form.the_donor_keeps_it_and_gives":
    "The donor keeps it and gives us a license",
  "admin.wizard.add_deed_form.yes_include_it": "Yes, include it",
  "admin.wizard.add_deed_form.no_leave_it_out": "No, leave it out",
  "admin.wizard.add_deed_form.your_copy_title": "Your copy: {title}",
  "admin.wizard.add_deed_form.a_new_deed_form": "A new deed form",
  "admin.wizard.add_deed_form.left_out": "Left out",
  "admin.wizard.add_deed_form.included": "Included",
  "admin.wizard.add_deed_form.saved_as_a_draft_approved_by":
    "Saved as a draft; approved by the person who approves deed wording",
  "admin.wizard.add_deed_form.a_draft_copy_your_changes_weren":
    "a draft copy. Your changes weren't saved ({problem}): make them on its page",
  "admin.wizard.add_deed_form.a_draft_deed_of_gift_form":
    "a draft deed of gift form, waiting for approval",
  "admin.wizard.add_deed_form.save_the_form_for_approval": "Save the form for approval",
  "admin.wizard.loan_cover.insurer_policy_number_to_ends_on":
    "{insurer}, {policyNumber}, to {endsOn}",
  "admin.wizard.loan_cover.policy_policy_number": "policy {policyNumber}",
  "admin.wizard.loan_cover.the_lender": "The lender",
  "admin.wizard.loan_cover.value_given_for_loan_in_loan": "Value given for loan in {loanNumber}",
  "admin.wizard.loan_cover.a_policy_not_in_oculus_yet": "A policy not in Oculus yet",
  "admin.wizard.add_borrow.who_is_lending_it": "Who is lending it?",
  "admin.wizard.add_borrow.the_lender_is_a_person_or":
    "The lender is a person or organization already in the catalog; add them with Add a person first if they aren't.",
  "admin.wizard.add_borrow.why_is_it_being_borrowed": "Why is it being borrowed?",
  "admin.wizard.add_borrow.an_exhibit_research_or_a_photograph":
    "An exhibit, research or a photograph: it is on the loan agreement and the record's history.",
  "admin.wizard.add_borrow.from_when_until_when": "From when until when?",
  "admin.wizard.add_borrow.the_loan_is_overdue_when_the":
    "The loan is overdue when the end date passes and an item hasn't gone back.",
  "admin.wizard.add_borrow.which_items_are_coming_and_what":
    "Which items are coming, and what are the lender's numbers?",
  "admin.wizard.add_borrow.each_item_is_a_record_here":
    "Each item is a record here with the lender's own number beside it, so it goes back to the right owner.",
  "admin.wizard.add_borrow.if_it_is_here_already_what":
    "If it is here already, what condition is it in?",
  "admin.wizard.add_borrow.a_condition_check_at_arrival_is":
    "A condition check at arrival is what the return is compared with. If it hasn't come yet, choose Not sure: Receive borrowed items asks when it does.",
  "admin.wizard.add_borrow.who_insures_it_and_for_how": "Who insures it, and for how much?",
  "admin.wizard.add_borrow.borrowed_things_are_usually_insured_by":
    "Borrowed things are usually insured by the lender or by you. The value is never shown publicly.",
  "admin.wizard.add_borrow.where_will_it_be_kept_and": "Where will it be kept and shown?",
  "admin.wizard.add_borrow.the_lender_usually_asks_and_the":
    "The lender usually asks, and the next person needs to know where it is.",
  "admin.wizard.add_borrow.what_is_the_loan_s_number": "What is the loan's number?",
  "admin.wizard.add_borrow.your_own_reference_like_2026_b":
    "Your own reference, like 2026-B-007; no two loans in share one.",
  "admin.wizard.add_borrow.kept_and_shown_kept_at": "Kept and shown: {keptAt}.",
  "admin.wizard.add_borrow.insured_by_the_lender": "Insured by the lender.",
  "admin.wizard.add_borrow.insured_by_us_while_it_is": "Insured by us while it is here{what}.",
  "admin.wizard.add_borrow.begin_on_to_end_on": "{beginOn} to {endOn}",
  "admin.wizard.add_borrow.find_checked_by_checked_by": "{find}, checked by {checkedBy}",
  "admin.wizard.add_borrow.insured_by_the_lender_2": "Insured by the lender",
  "admin.wizard.add_borrow.insured_by_us": "Insured by us",
  "admin.wizard.add_borrow.a_new_loan_in": "A new loan in",
  "admin.wizard.add_borrow.choose": "Choose",
  "admin.wizard.add_borrow.lender_s_number_for_title": "Lender's number for {title}",
  "admin.wizard.add_borrow.take_title_off_the_loan": "Take {title} off the loan",
  "admin.wizard.add_borrow.add": "Add",
  "admin.wizard.add_borrow.the_lender_insures_it": "The lender insures it",
  "admin.wizard.add_borrow.we_insure_it_while_it_is": "We insure it while it is here",
  "admin.wizard.add_borrow.loan_number": "Loan {number}",
  "admin.wizard.add_borrow.loan_in_number": "loan in {number}",
  "admin.wizard.add_borrow.a_loan_request_n_condition_checks":
    "a loan request. {failed, plural, one {# condition check wasn't} other {# condition checks weren't}} saved: record {failed, plural, one {it} other {them}} on the item",
  "admin.wizard.add_borrow.a_loan_request": "a loan request",
  "admin.wizard.add_borrow.save_the_loan_request": "Save the loan request",
  "admin.wizard.loan_move_rules.loan_loan_number_what": "Loan {loanNumber}{what}",
  "admin.wizard.loan_move_rules.checked_checked_by_checked_by": "{checked}. Checked by {checkedBy}",
  "admin.wizard.loan_move_rules.choose_at_least_one_item_to": "Choose at least one item to move.",
  "admin.wizard.loan_move_rules.nothing_was_moved_problem": "Nothing was moved. {problem}",
  "admin.wizard.loan_moves.spectrum_5_1_lending_objects": "Spectrum 5.1 lending objects",
  "admin.wizard.loan_moves.which_loan_is_leaving": "Which loan is leaving?",
  "admin.wizard.loan_moves.only_an_agreed_loan_can_leave":
    "Only an agreed loan can leave: record the signed agreement on the loan's page first.",
  "admin.wizard.loan_moves.which_items_are_going_now": "Which items are going now?",
  "admin.wizard.loan_moves.a_loan_can_leave_in_more":
    "A loan can leave in more than one trip. What stays behind is still owed to the borrower.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in":
    "What condition is each item in as it leaves?",
  "admin.wizard.loan_moves.this_is_what_its_return_is":
    "This is what its return is compared with, and what you show if it comes back damaged.",
  "admin.wizard.loan_moves.where_at_the_borrower_s_is": "Where at the borrower's is it going?",
  "admin.wizard.loan_moves.the_move_log_then_says_where":
    "The move log then says where every item is while it is away.",
  "admin.wizard.loan_moves.what_day_does_it_leave": "What day does it leave?",
  "admin.wizard.loan_moves.the_day_it_leaves_your_care":
    "The day it leaves your care, inside the loan's dates.",
  "admin.wizard.loan_moves.how_is_it_going": "How is it going?",
  "admin.wizard.loan_moves.the_courier_the_crate_who_carried":
    "The courier, the crate, who carried it: kept with the move.",
  "admin.wizard.loan_moves.which_loan_has_arrived": "Which loan has arrived?",
  "admin.wizard.loan_moves.only_an_agreed_loan_can_arrive":
    "Only an agreed loan can arrive: record the signed agreement on the loan's page first.",
  "admin.wizard.loan_moves.spectrum_5_1_borrowing_objects": "Spectrum 5.1 borrowing objects",
  "admin.wizard.loan_moves.which_items_are_here": "Which items are here?",
  "admin.wizard.loan_moves.check_each_against_the_lender_s":
    "Check each against the lender's own number, shown in brackets. Untick any that haven't come.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in_2":
    "What condition is each item in as it arrives?",
  "admin.wizard.loan_moves.this_is_what_you_compare_with":
    "This is what you compare with before it goes back. Tell the lender now about anything you find.",
  "admin.wizard.loan_moves.where_are_you_putting_it": "Where are you putting it?",
  "admin.wizard.loan_moves.the_room_shelf_or_case_it":
    "The room, shelf or case it will be kept in, so anyone can find it.",
  "admin.wizard.loan_moves.what_day_did_it_arrive": "What day did it arrive?",
  "admin.wizard.loan_moves.the_day_it_came_into_your":
    "The day it came into your care, inside the loan's dates.",
  "admin.wizard.loan_moves.what_is_the_entry_number_and":
    "What is the entry number, and how did it come?",
  "admin.wizard.loan_moves.this_makes_an_intake_with_a":
    "This makes an intake with a receipt for the lender, due back on the loan's end date. It takes Donor relations; choose Not sure to leave it out.",
  "admin.wizard.loan_moves.spectrum_5_1_object_entry": "Spectrum 5.1 object entry",
  "admin.wizard.loan_moves.anything_to_note_about_the_journey":
    "Anything to note about the journey?",
  "admin.wizard.loan_moves.which_loan_is_going_back": "Which loan is going back?",
  "admin.wizard.loan_moves.your_items_coming_home_or_borrowed":
    "Your items coming home, or borrowed items going back to their lender.",
  "admin.wizard.loan_moves.which_items_are_going_back_now": "Which items are going back now?",
  "admin.wizard.loan_moves.untick_any_that_aren_t_here":
    "Untick any that aren't here yet: the loan stays open, and overdue once its end date passes, until each one is back.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in_3": "What condition is each item in now?",
  "admin.wizard.loan_moves.compare_it_with_what_was_found":
    "Compare it with what was found before, shown beside each one. Do this before anyone signs for it.",
  "admin.wizard.loan_moves.where_is_it_going": "Where is it going?",
  "admin.wizard.loan_moves.the_shelf_or_room_it_goes":
    "The shelf or room it goes back to, or the lender's address for something borrowed.",
  "admin.wizard.loan_moves.what_day_did_it_go_back": "What day did it go back?",
  "admin.wizard.loan_moves.the_day_it_came_home_or":
    "The day it came home, or the day it left you for its lender.",
  "admin.wizard.loan_moves.how_did_it_travel": "How did it travel?",
  "admin.wizard.loan_moves.sent_out": "sent out",
  "admin.wizard.loan_moves.gone_back": "gone back",
  "admin.wizard.loan_moves.a_loan": "A loan",
  "admin.wizard.loan_moves.loan_loan_number": "Loan {loanNumber}",
  "admin.wizard.loan_moves.loan_loan_number_2": "loan {loanNumber}",
  "admin.wizard.loan_moves.done_n_items": "{done}: {n, plural, one {# item} other {# items}}",
  "admin.wizard.add_team_member.catalog_describe_items_and_people":
    "Catalog: describe items and people",
  "admin.wizard.add_team_member.scan_attach_photographs_and_scans":
    "Scan: attach photographs and scans",
  "admin.wizard.add_team_member.review_check_others_work_and_publish":
    "Review: check others' work and publish it",
  "admin.wizard.add_team_member.work_with_donors_gifts_deeds_and":
    "Work with donors: gifts, deeds and thank-yous",
  "admin.wizard.add_team_member.manage_the_site_its_settings_and":
    "Manage the site: its settings and its people",
  "admin.wizard.add_team_member.only_look_see_records_change_nothing":
    "Only look: see records, change nothing",
  "admin.wizard.add_team_member.who_is_joining_the_team": "Who is joining the team?",
  "admin.wizard.add_team_member.an_invitation_goes_only_to_the":
    "An invitation goes only to the address you type; its link is never shown here.",
  "admin.wizard.add_team_member.what_will_they_do": "What will they do?",
  "admin.wizard.add_team_member.each_job_is_a_role_and":
    "Each job is a role, and the role decides what they can see and change.",
  "admin.wizard.add_team_member.on_which_site": "On which site?",
  "admin.wizard.add_team_member.a_role_works_on_one_site":
    "A role works on one site, or on every site.",
  "admin.wizard.add_team_member.the_whole_catalog_or_one_part":
    "The whole catalog, or one part of it?",
  "admin.wizard.add_team_member.a_role_can_be_limited_to":
    "A role can be limited to one fonds, series or collection and everything filed in it. Skip this to give the whole catalog.",
  "admin.wizard.add_team_member.invite_email": "Invite {email}",
  "admin.wizard.add_team_member.only_scope_label": "Only {scopeLabel}",
  "admin.wizard.add_team_member.the_whole_catalog": "The whole catalog",
  "admin.wizard.add_team_member.every_site": "Every site",
  "admin.wizard.add_team_member.a_site_you_manage": "A site you manage",
  "admin.wizard.add_team_member.the_part_you_chose": "the part you chose",
  "admin.wizard.add_team_member.limited_to_scope_label": "(limited to {scopeLabel})",
  "admin.wizard.add_team_member.the_invitation_to_email_they_get":
    "the invitation to {email}. They get the {role} role{what} when they join",
  "admin.wizard.add_team_member.the_person": "the person",
  "admin.wizard.add_team_member.user_label_as_role": "{userLabel} as {role}",
  "admin.wizard.add_team_member.adding_someone_to_the_team": "Adding someone to the team",
  "admin.wizard.add_team_member.a_new_team_member": "A new team member",
  "admin.wizard.add_team_member.someone_new_invite_them_by_email":
    "Someone new: invite them by email",
  "admin.wizard.add_team_member.someone_already_in_the_organization":
    "Someone already in the organization",
  "admin.wizard.add_team_member.one_part_a_fonds_series_or":
    "One part: a fonds, series or collection",
  "admin.wizard.add_team_member.choose": "Choose",
  "admin.wizard.add_team_member.send_the_invitation_or_give_the":
    "Send the invitation or give the role",
  "admin.settings.profiles.tab": "Collection profiles",
  "admin.settings.profiles.title": "Collection profiles",
  "admin.settings.profiles.intro":
    "A profile is a ready-made set of templates, record types and reports for one kind of collection. Choose as many as you like. Adding a profile only adds: your own templates, record types and records are never changed or removed, so you can add another later.",
  "admin.settings.profiles.default": "(the usual choice for a historical society)",
  "admin.settings.profiles.record_types": "Record types: {types}.",
  "admin.settings.profiles.reports": "Reports for all staff: {reports}.",
  "admin.settings.profiles.report_has": "{name} (you have it)",
  "admin.settings.profiles.done_reports":
    "{count, plural, one {# report} other {# reports}} added to the Reports page.",
  "admin.settings.profiles.unfit_reports":
    "{count, plural, one {# report was} other {# reports were}} left out: your own form doesn't have every field {count, plural, one {it uses} other {they use}}.",
  "admin.settings.profiles.stage_set": "Working stages: {label} ({stages}).",
  "admin.settings.profiles.stage_set_kept":
    "Working stages: {label} ({stages}), not added: this kind of record has working stages already.",
  "admin.settings.profiles.done_stage_sets":
    "{count, plural, one {# set of working stages added.} other {# sets of working stages added.}}",
  "admin.settings.profiles.state.applied": "all added",
  "admin.settings.profiles.state.partly": "partly added",
  "admin.settings.profiles.state.not_applied": "not added",
  "admin.settings.profiles.apply": "Add the chosen profiles",
  "admin.settings.profiles.reauth": "To add profiles",
  "admin.settings.profiles.unreadable": "The profiles could not be read: {problem}",
  "admin.settings.profiles.done":
    "Added {templates, plural, one {# template} other {# templates}} and {types, plural, one {# record type} other {# record types}}. {kept, plural, =0 {Nothing you already had was changed.} one {# you already had was left as it is.} other {# you already had were left as they are.}}",
  "admin.settings.template_form.short_text": "Short text",
  "admin.settings.template_form.long_text": "Long text",
  "admin.settings.template_form.date_edtf": "Date (EDTF)",
  "admin.settings.template_form.pick_list": "Pick list",
  "admin.settings.template_form.subject_or_term": "Subject or term",
  "admin.settings.template_form.id_number": "ID number",
  "admin.settings.template_form.web_link": "Web link",
  "admin.settings.template_form.rights_statement": "Rights statement",
  "admin.settings.template_form.place": "Place",
  "admin.settings.template_form.link_to_another_record": "Link to another record",
  "admin.settings.template_form.group_of_fields_filled_in_together":
    "Group of fields (filled in together)",
  "admin.settings.template_form.number": "Number",
  "admin.settings.template_form.measurement": "Measurement",
  "admin.settings.template_form.money_staff_only": "Money (staff only)",
  "admin.settings.template_form.yes_or_no": "Yes or no",
  "admin.settings.template_form.length_of_time": "Length of time",
  "admin.settings.template_form.map_coordinates": "Map coordinates",
  "admin.settings.template_form.email_address_staff_only": "Email address (staff only)",
  "admin.settings.template_form.phone_number_staff_only": "Phone number (staff only)",
  "admin.settings.template_form.screen_index": "Screen {index}",
  "admin.settings.template_form.field_index": "Field {index}",
  "admin.settings.bags.value_kb": "{value} KB",
  "admin.settings.bags.to_fixed_mb": "{toFixed} MB",
  "admin.settings.bags.to_fixed_gb": "{toFixed} GB",
  "admin.settings.identifier_type_form.records_may_share_a_number": "Records may share a number",
  "admin.settings.identifier_type_form.no_two_records_at_once": "No two records at once",
  "admin.settings.identifier_type_form.never_reused_even_after_a_number":
    "Never reused, even after a number is retired",
  "admin.settings.identifier_type_form.typed_in_by_staff": "Typed in by staff",
  "admin.settings.identifier_type_form.year_then_a_number_that_restarts":
    "Year, then a number that restarts each year (2026.015)",
  "admin.settings.identifier_type_form.a_fixed_start_then_a_running":
    "A fixed start, then a running number (DHS-0001)",
  "admin.settings.identifier_type_form.year_separator_repeat": "Year{separator}{repeat}",
  "admin.settings.identifier_type_form.typed_in": "Typed in",
  "admin.settings.download_parts.stopped_at_part_part_code": "Stopped at part {part}: {code}",
  "admin.settings.preservation.value_kb": "{value} KB",
  "admin.settings.preservation.to_fixed_mb": "{toFixed} MB",
  "admin.settings.preservation.to_fixed_gb": "{toFixed} GB",
  // The Deleted list (S-556b, D-586).
  "deleted.nav": "Deleted records",
  "deleted.title": "Deleted records",
  "deleted.lead":
    "Deleted records you can still bring back. A record comes back as a draft with its history, and is never published again on its own. Both the deletion and the restore stay in its history and the audit trail.",
  "deleted.days_line":
    "A deletion can be undone for {days} days; after that it is made final within the hour and can never be restored.",
  "deleted.none": "No deleted records you can restore.",
  "deleted.caption": "Deleted records, newest deletion first",
  "deleted.col_record": "Record",
  "deleted.col_deleted": "Deleted",
  "deleted.col_until": "Can be restored until",
  "deleted.col_action": "Restore",
  "deleted.by_line": "{when} by {who}",
  "deleted.reason": "Reason: {reason}",
  "deleted.restore": "Restore…",
  "deleted.restore_label": "Restore {title}…",
  "deleted.confirm_label": "Restore {title}",
  "deleted.confirm": "It comes back as a draft.",
  "deleted.confirm_not_back":
    "Not brought back: other sites it was shown on, visitors' messages about it, visitors' lists it was in, open invitations, and merges into it.",
  "deleted.confirm_no_links": "Every link it had still points at a living record.",
  "deleted.confirm_links": "Links to records deleted since will be dropped: {links}.",
  "deleted.dropped_field": "{field} ({count})",
  // What was deleted with it (S-929).
  "deleted.with": "With {scans} scan(s) and {files} file(s)",
  "deleted.confirm_with":
    "{scans} scan(s) and {files} file(s) come back with it, still tied to it.",
  "deleted.confirm_missing":
    "These files can't come back, because their copies are no longer on the server: {files}.",
  "deleted.restored_with": "{scans} scan(s) and {files} file(s) came back with it.",
  "deleted.restore_now": "Restore as a draft",
  "deleted.cancel": "Cancel",
  "deleted.restored": "{title} is back, as a draft.",
  "deleted.restored_dropped": "Links dropped: {links}.",
  "deleted.open_record": "Open it",
  // Files removed before the deletion, offered back (S-582, D-591).
  "deleted.files_title": "Files removed before it was deleted",
  "deleted.files_lead":
    "These files were taken off it in the days before its deletion, and their copies may still be on the server. Bring back the ones you want; each comes back with its old name and is checked again as any upload.",
  "deleted.file_removed": "removed {when}",
  "deleted.files_bring_back": "Bring back the ticked files",
  "deleted.files_back": "{count} file(s) brought back.",
  "deleted.files_held":
    "Some wait for approval before the public sites show them, as any new file of a published record.",
  "deleted.files_gone":
    "{count} could not be: their copies are no longer on the server. Upload them again if you have them.",
  "deleted.more": "Show more",
  "deleted.days_title": "Days a deletion can be undone",
  "deleted.days_label": "Days",
  "deleted.days_help":
    "1 to 365; 30 when not set. Lowering it takes records deleted longer ago out of reach at once, and their deletions are made final within the hour; raising it never brings back a deletion made final.",
  "deleted.days_save": "Save",
  "deleted.days_saved": "Saved.",
  "deleted.days_conflict":
    "Someone else changed System settings meanwhile. Reload the page and try again.",
  "deleted.days_reauth": "For changes to System settings",
  // The Object name field's Nomenclature picker (S-558b, D-588).
  "nomenclature.open": "Find {field} in Nomenclature",
  "nomenclature.group": "Nomenclature terms for {field}",
  "nomenclature.search_label": "Words in the object name",
  "nomenclature.search_help":
    "In any order, such as water jar. Picking a term fills the category, class and sub-class where the form has them. A name not in the list can be typed in the field as a local term.",
  // Core's NOMENCLATURE_ATTRIBUTION, as words (core's module isn't for the browser).
  "nomenclature.attribution":
    "Nomenclature for Museum Cataloging, AASLH and the Canadian Heritage Information Network (CHIN), CC BY 4.0, nomenclature.info",
  "nomenclature.search": "Search",
  "nomenclature.close": "Close",
  "nomenclature.results": "Nomenclature terms found",
  "nomenclature.likely": "Nomenclature terms the name in the field most likely is",
  "nomenclature.no_likely":
    "No Nomenclature term shares a word with the name in the field. Search other words, or keep it as a local term.",
  "nomenclature.pick": "Use {label}",
  "nomenclature.no_match":
    "No Nomenclature term has all these words. Try fewer words, or type the name in the field as a local term.",
  "nomenclature.none_loaded":
    "No Nomenclature terms are loaded on this install yet. Whoever runs the server loads them once from a Nomenclature file, as the database owner, with npm run nomenclature:load; until then, type the name as a local term.",
  "site_setup.title": "Set up a site step by step",
  "site_setup.link": "Set up a site step by step",
  "site_setup.link_help":
    "A guided way to make a site: its kind, name and address, what you'll catalog and who can see it.",
  "site_setup.reauth": "For setting up a site",
  "site_setup.kind_title": "What kind of site is it?",
  "site_setup.kind_legend": "Kind of site",
  "site_setup.kind.archive": "Archive",
  "site_setup.kind.archive_help":
    "Papers, photographs and records described in collections and series. Suggests the local history profile: finding-aid templates, objects, people and places.",
  "site_setup.kind.library": "Library",
  "site_setup.kind.library_help":
    "Books and other published things lent or read on site. Suggests the small library profile: books, serials and their copies.",
  "site_setup.kind.museum": "Museum",
  "site_setup.kind.museum_help":
    "Objects with their makers, history and storage. Suggests the local history profile; fine art, anthropology or natural history can be added beside it.",
  "site_setup.kind.exhibit": "Exhibit only",
  "site_setup.kind.exhibit_help":
    "Public pages and exhibitions showing records kept on your other sites. Suggests no new templates.",
  "site_setup.kind_later":
    "The kind only suggests what the next steps tick. Nothing is kept from it, and every choice can be changed later.",
  "site_setup.name_title": "Its name and public address",
  "site_setup.address_own_host":
    "On this server each site's public address is its own host, set in the server's settings (OCULUS_PUBLIC_SITES). Check my setup says if the new site still needs one.",
  "site_setup.address_help":
    "The site's public pages will be at {address}. Lower-case letters, digits and single hyphens. Leave it empty to have one made from the site's name.",
  "site_setup.belongs_to":
    "It will belong to {organization}. For a site of another organization, use Add a site under System settings › Sites.",
  "site_setup.create": "Make the site",
  "site_setup.created": "Made the site “{name}”, with draft pages, menus and a footer.",
  "site_setup.created_at": "Its public pages are at {address}.",
  "site_setup.name_later": "Rename it or change its address later under System settings › Sites.",
  "site_setup.catalog_title": "What will you catalog?",
  "site_setup.catalog_lead":
    "Ready-made templates and record types for the kind of collection. The usual choice for this kind of site is ticked. Adding a profile only adds what your organization doesn't have yet, for all its sites, and never changes your own.",
  "site_setup.profile_has": "{profile} (already added)",
  "site_setup.add_profiles": "Add the ticked profiles",
  "site_setup.profiles_added":
    "Added {templates, plural, one {# template} other {# templates}} and {types, plural, one {# record type} other {# record types}}.",
  "site_setup.catalog_later":
    "Add more later under System settings › Collection profiles, and change the templates under Templates and Record types. You can also go on without adding any.",
  "site_setup.access_title": "Who can see the public site?",
  "site_setup.access_legend": "Who can see it",
  "site_setup.access.restricted": "Staff only for now",
  "site_setup.access.restricted_help":
    "Closed to the public while you fill it in: every page says the site is restricted and nothing else. The usual choice for a new site.",
  "site_setup.access.password": "Password",
  "site_setup.access.password_help":
    "Visitors enter the site's password first. Give it only to the people who should see the site.",
  "site_setup.access.open": "Open",
  "site_setup.access.open_help": "Anyone can see the pages you publish.",
  "site_setup.access_no_password":
    "This site has no password yet, so it stays closed to visitors until a system manager sets one under System settings › Sites.",
  "site_setup.access_save": "Keep this choice",
  "site_setup.access_saved": "Who can see it: {choice}.",
  "site_setup.access_later": "Change it later in the site's Site settings.",
  "site_setup.finish_title": "Check and open",
  "site_setup.finish_lead": "“{name}” is ready to fill in.",
  "site_setup.finish_no_profiles": "No collection profile was added.",
  "site_setup.finish_access_unchanged": "Who can see it was left as it was.",
  "site_setup.finish_drafts":
    "Its starting pages are drafts: fill in the wording in brackets in Site Design, then publish.",
  "site_setup.later_title": "Next, and where to change things later",
  "site_setup.later_design": "Site Design: its look, pages, menus and footer",
  "site_setup.later_settings": "Site settings: who can see it, rights choices and more",
  "site_setup.later_ids": "ID numbers: how its records are numbered",
  "site_setup.later_publishing": "Publishing: the approval step and the accessibility check",
  "site_setup.later_people": "People: invite people and give them roles on this site",
  "site_setup.no_address_yet": "It has no public address yet, so there is no public site to open.",
  "site_setup.view_public_site": "View public site",
  "site_setup.first_item": "Catalog your first item",
  "nagpra.files.kept": "Kept from view (NAGPRA)",
  "nagpra.files.kept_note":
    "This record is marked as possibly NAGPRA-related. Its files are listed, but only someone with NAGPRA access can open, preview or download them.",
  "site_setup.ids_title": "How will you number things?",
  "site_setup.ids_lead":
    "ID numbers are shared by every site of your organization. Each kind of number either is typed in by staff or is given out in order, and the first number it gives out is shown here.",
  "site_setup.ids_none": "Your organization has no ID numbers yet.",
  "site_setup.ids_list": "Your organization's ID numbers",
  "site_setup.ids_typed": "{name}: typed in by staff",
  "site_setup.ids_auto": "{name}: given out in order, starting at {first}",
  "site_setup.ids_new": "Add a way of numbering",
  "site_setup.ids_name": "Its name",
  "site_setup.ids_name_help": "For example Accession number or Library number.",
  "site_setup.ids_style": "How the numbers look",
  "site_setup.ids_style.prefix": "A fixed start, then a running number (DPL1, DHS-0001)",
  "site_setup.ids_style.year": "The year, then a number that restarts each year (2026.001)",
  "site_setup.ids_start": "The fixed start",
  "site_setup.ids_start_help": "Letters and marks such as DPL or DHS-. It can't end with a digit.",
  "site_setup.ids_digits": "Digits in the running number",
  "site_setup.ids_digits_help":
    "1 to {most}. Shorter numbers are padded with zeros: 4 digits gives 0001.",
  "site_setup.ids_start_digit":
    "The fixed start can't end with a digit, or the numbers couldn't be told apart from it.",
  "site_setup.ids_preview_waiting": "The first number will show here.",
  "site_setup.ids_preview": "The first number will be {first}.",
  "site_setup.ids_add": "Add this way of numbering",
  "site_setup.ids_added": "Added {name}.",
  "site_setup.ids_later":
    "Change these later, or add a format check, under System settings › ID numbers. New ones are staff only and never reuse a number until you change that there.",
  "site_setup.publishing_title": "Rights and publishing",
  "site_setup.approval_title": "The approval step",
  "site_setup.approval_on": "Records are reviewed before they are published",
  "site_setup.approval_help":
    "When it is on, editors submit records for review and a reviewer publishes them. It applies to every site of your organization.",
  "site_setup.approval_save": "Keep this choice",
  "site_setup.approval_saved_on": "The approval step is on.",
  "site_setup.approval_saved_off": "The approval step is off.",
  "site_setup.rights_default":
    "A record's rights statement is chosen when it is catalogued, from the choices ticked above; there is no default statement to set.",
  "site_setup.accessibility":
    "The accessibility check is always on: every page, theme and colour is checked against WCAG 2.2 AA before it is published, and anything that fails waits until it is fixed.",
  "site_setup.publishing_later":
    "Change the approval step later under System settings › Publishing, and the rights choices in the site's Site settings.",
  "site_setup.look_title": "How should it look?",
  "site_setup.look_lead":
    "A theme sets the public site's colours, fonts and layouts, and passes the accessibility check as it comes. Choosing one puts it live on this site at once; its pages stay drafts.",
  "site_setup.look_legend": "Theme",
  "site_setup.look_current": "{name} (this site's theme)",
  "site_setup.look_starter": "{name} (installed when you choose it)",
  "site_setup.look_use": "Use this theme",
  "site_setup.look_saved": "Its theme: {name}.",
  "site_setup.look_warnings":
    "The accessibility check found things that may make the site harder to use with {name}:",
  "site_setup.look_anyway": "Use it anyway",
  "site_setup.look_later":
    "Change the theme, its colours, fonts and logo later in Site Design › Themes and Theme settings.",
  "site_setup.finish_look_unchanged": "Its theme was left as it was.",
  "site_setup.title_site": "Set up “{name}” step by step",
  "site_setup.site_link": "Set up this site step by step",
  "site_setup.site_managers_only": "Only this site's managers and system managers can set it up.",
  "site_setup.pages_title": "Its starting pages",
  "site_setup.pages_lead":
    "The site starts with draft pages whose wording in square brackets is yours to fill in. Nothing shows to the public until you publish it.",
  "site_setup.pages_list": "The site's pages",
  "site_setup.pages_page": "{title} ({address})",
  "site_setup.pages_legal_all":
    "It has its privacy notice, terms of use and accessibility statement.",
  "site_setup.pages_legal_title": "Legal pages from the approved wording",
  "site_setup.pages_legal_lead":
    "Add {pages} from the starter wording your organization's attorney approved, as drafts linked from every page's footer once published.",
  "site_setup.pages_features": "Include the paragraphs for what this site uses",
  "site_setup.pages_legal_add": "Add the legal pages",
  "site_setup.pages_added": "Added {count, plural, one {# page} other {# pages}} to the drafts.",
  "site_setup.pages_later":
    "Fill in the words in brackets, change the pages and publish them in Site Design › Pages.",
  "site_setup.people_title": "Who works here?",
  "site_setup.people_lead":
    "Give people a role on this site. A role says what they may do here: catalog, review, manage the site and so on.",
  "site_setup.people_none": "Nobody has a role on this site yet, apart from system managers.",
  "site_setup.people_list": "People with a role here",
  "site_setup.people_row": "{name}: {roles}",
  "site_setup.people_give": "Give someone a role here",
  "site_setup.people_person": "Person",
  "site_setup.people_choose_person": "Choose a person",
  "site_setup.people_role": "Role",
  "site_setup.people_choose_role": "Choose a role",
  "site_setup.people_role_help": "Only the roles you may give are offered.",
  "site_setup.people_give_button": "Give the role",
  "site_setup.people_given": "{name} is now {role} on this site.",
  "site_setup.people_invite": "Invite someone new",
  "site_setup.people_email": "Their email address",
  "site_setup.people_invite_help":
    "They get an email with a link that works for 7 days. Give them a role here once they have accepted.",
  "site_setup.people_invite_button": "Send the invitation",
  "site_setup.people_invited": "An invitation is on its way to {email}.",
  "site_setup.people_later": "Change roles later under People.",
  "site_setup.address_check": "Check the address",
  "site_setup.address_answers": "{address} answers.",
  "site_setup.address_not_yet":
    "The address doesn't answer yet (the server said {status}). Check the server's settings, or ask whoever runs it.",
  "site_setup.address_unreachable":
    "The address couldn't be reached. Check the server's settings, or ask whoever runs it.",
  "site_setup.address_elsewhere":
    "{address} is on a host of its own, which this page can't check. Open View public site to see that it answers.",
  "nagpra.docs.title": "Summaries and inventories",
  "nagpra.docs.lead":
    "NAGPRA summaries and inventories of every site you may see, soonest deadline first. Oculus works out the rule's deadlines and reminds you 90 and 30 days ahead; nothing is sent. Not legal advice.",
  "nagpra.docs.by_deadline": "By deadline (today is {today})",
  "nagpra.docs.none": "There are no summaries or inventories yet.",
  "nagpra.docs.unknown_site": "Another site",
  "nagpra.docs.kind.summary": "Summary",
  "nagpra.docs.kind.inventory": "Inventory",
  "nagpra.docs.kind_label": "Summary or inventory",
  "nagpra.docs.due": "due {day}",
  "nagpra.docs.completed": "completed {day}",
  "nagpra.docs.entries": "{count, plural, one {# entry} other {# entries}}",
  "nagpra.docs.extension_waiting": "An extension waits for a decision.",
  "nagpra.docs.reminder.overdue": "The deadline, {day}, has passed.",
  "nagpra.docs.reminder.within_30_days": "Due within 30 days, on {day}.",
  "nagpra.docs.reminder.within_90_days": "Due within 90 days, on {day}.",
  "nagpra.docs.notice_reminder": "Notice of inventory completion: {text}",
  "nagpra.docs.notice_due": "The notice of inventory completion is due {day}.",
  "nagpra.docs.start": "Start a summary or inventory",
  "nagpra.docs.site": "Site",
  "nagpra.docs.start_button": "Start it",
  "nagpra.docs.day_help": "A day, as YYYY-MM-DD.",
  "nagpra.docs.situation.acquired": "Acquired (a transfer included)",
  "nagpra.docs.situation.located": "Located (thought lost)",
  "nagpra.docs.situation.federal_funds": "First received Federal funds",
  "nagpra.docs.situation.submitted_before_2024":
    "Submitted before the 2024 rule, no notice published",
  "nagpra.docs.fields": "Details and deadline",
  "nagpra.docs.field.title": "Title",
  "nagpra.docs.field.situation": "What started the clock",
  "nagpra.docs.field.situation_on": "Day the clock started",
  "nagpra.docs.field.description": "Description (for a summary, the estimated number of items)",
  "nagpra.docs.field.location": "Where they were removed",
  "nagpra.docs.field.acquisition": "How they were acquired",
  "nagpra.docs.field.hazards": "Hazardous substances known to have been used",
  "nagpra.docs.field.other": "Other information",
  "nagpra.docs.field.due_on": "Deadline set by hand (leave empty to work it out)",
  "nagpra.docs.due_help": "Worked out from the rule: {day}.",
  "nagpra.docs.field.completed_on": "Day it was completed (leave empty while not)",
  "nagpra.docs.save": "Save",
  "nagpra.docs.due_source.worked_out": "deadline worked out",
  "nagpra.docs.due_source.staff": "deadline set by hand",
  "nagpra.docs.due_source.extension": "deadline moved by an extension",
  "nagpra.docs.entries_title": "Entries",
  "nagpra.docs.totals_inventory":
    "In all: {individuals} individuals, {objects} associated funerary objects.",
  "nagpra.docs.totals_summary": "In all: {objects} objects.",
  "nagpra.docs.no_entries": "No records are listed yet.",
  "nagpra.docs.col.record": "Record",
  "nagpra.docs.col.individuals": "Individuals",
  "nagpra.docs.col.objects": "Objects",
  "nagpra.docs.col.determination": "Determination",
  "nagpra.docs.col.actions": "Actions",
  "nagpra.docs.entry_hidden": "A record not shown on this site",
  "nagpra.docs.entry_remove": "Take it off",
  "nagpra.docs.entry_add": "Add or change an entry",
  "nagpra.docs.entry_add_help":
    "Only records of this site marked possibly NAGPRA-related, of a category this kind covers. Give the record's ID; an entry already listed is changed.",
  "nagpra.docs.field.record_id": "Record ID",
  "nagpra.docs.field.note": "Note",
  "nagpra.docs.entry_save": "Save the entry",
  "nagpra.docs.determination.not_made": "Not yet made",
  "nagpra.docs.determination.lineal_descendant": "Lineal descendant identified",
  "nagpra.docs.determination.clearly_identified": "Cultural affiliation clearly identified",
  "nagpra.docs.determination.reasonably_identified": "Cultural affiliation reasonably identified",
  "nagpra.docs.determination.none": "None could be identified",
  "nagpra.docs.extensions": "Extensions",
  "nagpra.docs.no_extensions": "No extension has been asked for.",
  "nagpra.docs.extension_asked": "Asked for on {day}, before the deadline of {before}.",
  "nagpra.docs.extension_granted": "Granted on {day}: the deadline is now {due}.",
  "nagpra.docs.extension_denied": "Denied on {day}.",
  "nagpra.docs.extension_agreed": "Agreed in writing by: {parties}",
  "nagpra.docs.extension_decide": "Record the decision",
  "nagpra.docs.extension_grant": "Granted",
  "nagpra.docs.extension_deny": "Denied",
  "nagpra.docs.extension_request": "Record an extension asked for",
  "nagpra.docs.extension_record": "Record the request",
  "nagpra.docs.field.decided_on": "Day it was decided",
  "nagpra.docs.field.new_due_on": "New deadline (when granted)",
  "nagpra.docs.field.requested_on": "Day it was asked for",
  "nagpra.docs.field.agreed_by": "Consulting parties who agreed in writing (one a line)",
  "nagpra.docs.field.plan": "Plan to finish",
  "nagpra.docs.field.funding": "Funding proposal",
  "nagpra.docs.drafts": "Drafted notices",
  "nagpra.docs.drafts_help":
    "A draft to edit and copy into your own notice. Oculus sends and publishes nothing; check it against the rule.",
  "nagpra.docs.draft_which": "Which notice",
  "nagpra.docs.draft_completion": "Notice of inventory completion",
  "nagpra.docs.draft_repatriation": "Notice of intended repatriation",
  "nagpra.docs.field.institution": "Museum or institution",
  "nagpra.docs.field.contact": "Contact (name, address, phone, email)",
  "nagpra.docs.draft_text": "The draft",
  "nagpra.docs.draft_copy": "Copy the draft",
  "nagpra.docs.draft_copied": "Copied.",
  "nagpra.docs.history": "History",
  "nagpra.docs.history_show": "Show the history",
  "nagpra.consult.parties": "Consulting parties",
  "nagpra.consult.no_parties": "No consulting parties yet.",
  "nagpra.consult.party_hidden": "A party out of this site",
  "nagpra.consult.party_remove": "Take off",
  "nagpra.consult.party_add": "Add a consulting party",
  "nagpra.consult.party_add_help":
    "Give the record ID of a person, family or organization authority of this site. A party named in a consultation stays.",
  "nagpra.consult.party_record_id": "Authority's record ID",
  "nagpra.consult.party_kind": "Kind",
  "nagpra.consult.party_save": "Add the party",
  "nagpra.consult.kind.indian_tribe": "Indian Tribe",
  "nagpra.consult.kind.native_hawaiian_organization": "Native Hawaiian organization",
  "nagpra.consult.kind.lineal_descendant": "Lineal descendant",
  "nagpra.consult.title": "Record of consultation",
  "nagpra.consult.none": "No consultation recorded yet.",
  "nagpra.consult.with": "With: {parties}",
  "nagpra.consult.present_was": "Present: {text}",
  "nagpra.consult.received_was": "Received: {day} · proof: {proof}",
  "nagpra.consult.answer_due": "Answer due by {day}.",
  "nagpra.consult.answer_overdue": "The answer was due by {day} and is still pending.",
  "nagpra.consult.outcome_is": "Outcome: {outcome}",
  "nagpra.consult.outcome_label": "Outcome",
  "nagpra.consult.outcome_save": "Save the outcome",
  "nagpra.consult.outcome.pending": "not yet known",
  "nagpra.consult.outcome.concurrence": "concurrence",
  "nagpra.consult.outcome.disagreement": "disagreement",
  "nagpra.consult.outcome.nonresponse": "no response",
  "nagpra.consult.method.email": "Email, with proof of receipt",
  "nagpra.consult.method.personal_delivery": "Personal delivery",
  "nagpra.consult.method.delivery_service": "Private delivery service",
  "nagpra.consult.method.certified_mail": "Certified mail",
  "nagpra.consult.method.meeting": "Meeting",
  "nagpra.consult.method.phone": "Phone call",
  "nagpra.consult.method.video": "Video call",
  "nagpra.consult.method.other": "Other",
  "nagpra.consult.record": "Record a consultation",
  "nagpra.consult.held_on": "Day sent or held",
  "nagpra.consult.method_label": "How",
  "nagpra.consult.subject": "What it was about",
  "nagpra.consult.with_label": "With which parties",
  "nagpra.consult.present": "Who was present",
  "nagpra.consult.proof": "Proof of receipt",
  "nagpra.consult.received_on": "Day received",
  "nagpra.consult.response_days": "Days given for an answer",
  "nagpra.consult.response_days_help":
    "Counted from the day sent; a due day on a weekend or Federal holiday moves to the next business day. Leave empty when no answer is asked for.",
  "nagpra.consult.notes": "Notes",
  "nagpra.consult.record_save": "Record the consultation",
  "nagpra.consult.files": "Letters and files",
  "nagpra.consult.no_files": "No letters or files yet.",
  "nagpra.consult.file_download": "Download {name}",
  "nagpra.consult.file_remove": "Take off {name}",
  "nagpra.consult.file_add": "Add a letter or file",
  "nagpra.consult.file_help":
    "A letter sent, its proof of receipt, an answer or meeting notes. Kept for staff with the NAGPRA permissions only, and scanned for viruses before anyone can download it.",
  "nagpra.consult.file_uploading": "Uploading {name}…",
  "nagpra.consult.file_added": "Added {name}.",
  "nagpra.consult.file_not_added": "{name} wasn't added: {reason}",
  "nagpra.consult.file_removed": "Took off {name}.",
  "nagpra.req.title": "Repatriation requests",
  "nagpra.req.help":
    "Written requests for the entries here, and what happened to each. The days are worked out from 43 CFR 10.9 and 10.10. This isn't legal advice, and Oculus sends nothing.",
  "nagpra.req.none": "No requests yet.",
  "nagpra.req.needs": "Add the entries and the consulting parties first: a request names both.",
  "nagpra.req.open_count": "{count, plural, one {# open request} other {# open requests}}",
  "nagpra.req.reminder": "Repatriation request: {text}",
  "nagpra.req.from": "{parties}, received {day}",
  "nagpra.req.counted": "Counted from {day} under the rule, because it came before.",
  "nagpra.req.due_between": "Next: {step}, between {from} and {to} ({rule}).",
  "nagpra.req.due_by": "Next: {step}, by {to} ({rule}).",
  "nagpra.req.competes":
    "Another request asks for some of the same items: received {day}, on {title}.",
  "nagpra.req.support_was": "Given in support: {text}",
  "nagpra.req.sensitive_was": "Asked to keep from the public: {text}",
  "nagpra.req.status.waiting_notice":
    "Waiting for the notice of inventory completion to be published.",
  "nagpra.req.status.answer_due": "Waiting for your written answer.",
  "nagpra.req.status.more_information":
    "Doesn't meet the criteria. Answer again if more information comes.",
  "nagpra.req.status.possession_asserted": "Refused: a right of possession was asserted.",
  "nagpra.req.status.competing": "Competing requests: decide between the requestors.",
  "nagpra.req.status.stayed": "Repatriation is stayed.",
  "nagpra.req.status.notice_due": "Submit the notice of intended repatriation.",
  "nagpra.req.status.notice_out": "Waiting for the notice to be published.",
  "nagpra.req.status.statement_due": "Send the repatriation statement.",
  "nagpra.req.status.transfer_due":
    "Statement sent. Agree on the transfer with the requestor, then record it.",
  "nagpra.req.status.repatriated": "Repatriated.",
  "nagpra.req.status.not_chosen": "Closed: another requestor was chosen.",
  "nagpra.req.status.withdrawn": "Withdrawn.",
  "nagpra.req.step.answer": "Written answer",
  "nagpra.req.step.competing_letter": "Letter to every requestor about competing requests",
  "nagpra.req.step.determination": "Decision between competing requests",
  "nagpra.req.step.notice_submitted": "Notice of intended repatriation submitted",
  "nagpra.req.step.notice_returned": "Notice returned for changes",
  "nagpra.req.step.notice_published": "Notice published in the Federal Register",
  "nagpra.req.step.notice_of_completion": "Notice of inventory completion submitted",
  "nagpra.req.step.stay": "Repatriation stayed",
  "nagpra.req.step.resolution": "Stay ended",
  "nagpra.req.step.statement": "Repatriation statement",
  "nagpra.req.step.transfer": "Physical transfer",
  "nagpra.req.step.withdrawn": "Request withdrawn",
  "nagpra.req.outcome.meets": "meets the criteria",
  "nagpra.req.outcome.not_met": "doesn't meet the criteria; more information asked for",
  "nagpra.req.outcome.right_of_possession": "refused, asserting a right of possession",
  "nagpra.req.outcome.competing": "competing requests received",
  "nagpra.req.outcome.chosen": "this requestor",
  "nagpra.req.outcome.not_chosen": "another requestor",
  "nagpra.req.outcome.undetermined": "can't be determined (repatriation is stayed)",
  "nagpra.req.outcome.court": "by a court",
  "nagpra.req.outcome.study": "for a scientific study the Assistant Secretary agreed to",
  "nagpra.req.outcome.favoured": "resolved for this requestor",
  "nagpra.req.outcome.not_favoured": "resolved for someone else",
  "nagpra.req.outcome.study_ended": "the study was completed",
  "nagpra.req.late": "late",
  "nagpra.req.late_was": "Why it was late: {text}",
  "nagpra.req.resolved_was": "Resolved on {day}",
  "nagpra.req.taken_back": "Taken back on {day}: {text}",
  "nagpra.req.exit_link": "Open the object exit",
  "nagpra.req.next": "Record what happened next",
  "nagpra.req.step_label": "What happened",
  "nagpra.req.outcome_label": "How it went",
  "nagpra.req.done_on": "Day it was sent or done",
  "nagpra.req.resolved_on": "Day it was resolved or the study completed",
  "nagpra.req.text": "Details",
  "nagpra.req.text_help":
    "Needed when a request is refused, for a decision between requestors, and for a stay and its end.",
  "nagpra.req.late_reason": "Why it was late",
  "nagpra.req.late_reason_help": "Only when it was done after its last day.",
  "nagpra.req.step_save": "Record this step",
  "nagpra.req.transfer": "Record the physical transfer",
  "nagpra.req.transfer_help":
    "This makes an object exit with the reason Repatriation, naming the requestor and every item asked for. Only people who may see NAGPRA records see that exit.",
  "nagpra.req.transfer_on": "Day it was transferred",
  "nagpra.req.exit_number": "Exit number",
  "nagpra.req.authorised_by": "Authorised by",
  "nagpra.req.method_label": "How it left",
  "nagpra.req.method.none": "Not recorded",
  "nagpra.req.method.in_person": "In person",
  "nagpra.req.method.post": "By post",
  "nagpra.req.method.courier": "By courier",
  "nagpra.req.method.collected": "Collected",
  "nagpra.req.method.other": "Other",
  "nagpra.req.transfer_save": "Record the transfer",
  "nagpra.req.take_back": "Take the last step back",
  "nagpra.req.take_back_reason": "Why it is taken back",
  "nagpra.req.take_back_help":
    "For a step recorded by mistake. It stays on record as taken back; a transfer's object exit is cancelled.",
  "nagpra.req.take_back_save": "Take it back",
  "nagpra.req.draft": "Draft to copy and edit",
  "nagpra.req.draft_none": "None",
  "nagpra.req.edit": "Change this request",
  "nagpra.req.record": "Record a request",
  "nagpra.req.received_on": "Day the request was received",
  "nagpra.req.who": "Who asks (more than one is a joint request)",
  "nagpra.req.what": "What they ask for",
  "nagpra.req.support": "Information given in support",
  "nagpra.req.sensitive": "What they asked to keep from the public",
  "nagpra.req.save": "Save the request",
  "nagpra.req.notice_not_sent": "Not submitted yet.",
  "nagpra.req.notice_submitted": "Submitted on {day}. Waiting to be published.",
  "nagpra.req.notice_returned": "Returned on {day}. Send it again within 14 days.",
  "nagpra.req.notice_published": "Published on {day}. Requests may be answered 30 days after it.",
  "nagpra.req.submitted_on": "Day the notice was submitted",
  "nagpra.req.returned_on": "Day it was returned for changes (empty once sent again)",
  "nagpra.req.published_on": "Day it was published in the Federal Register",
  "nagpra.req.notice_save": "Save the notice's days",
  "position.title": "Position on a map",
  "position.help":
    "Where this record belongs on a map. Public maps show only published records, and you choose how exactly: blur it to about a kilometre for a grave, a find site or a private house, or keep it off public maps.",
  "position.none": "No position yet.",
  "position.now": "At {latitude}, {longitude} ({precision}).",
  "position.latitude": "Latitude (−90 to 90, such as 29.46)",
  "position.longitude": "Longitude (−180 to 180, such as -95.05)",
  "position.latitude_bad": "Write a latitude from −90 to 90, such as 29.46.",
  "position.longitude_bad": "Write a longitude from −180 to 180, such as -95.05.",
  "position.precision_label": "On public maps",
  "position.precision.exact": "shown exactly",
  "position.precision.blurred": "blurred to about a kilometre",
  "position.precision.hidden": "not shown",
  "position.pick": "Pick on a map",
  "position.type": "Type the coordinates",
  "position.pick_close": "Close the map",
  "position.map.loading": "Opening the map…",
  "position.map.none":
    "Maps are turned off in System settings, so type the latitude and longitude instead.",
  "position.map.label": "Map to pick the position on",
  "position.map.help":
    "Click or tap the spot. Drag to move the map; double-click to zoom in. With the keyboard: arrow keys move it, + and − zoom, and Enter picks the spot in the middle.",
  "position.map.zoom_in": "Zoom in",
  "position.map.zoom_out": "Zoom out",
  "position.map.pick_middle": "Pick the middle of the map",
  "position.map.picked": "Picked {latitude}, {longitude}. Save the position to keep it.",
  "position.map.no_pictures":
    "The map's pictures didn't load. Reload the page if the map provider was just changed in System settings; you can still type the latitude and longitude.",
  "position.save": "Save the position",
  "position.saved": "Position saved.",
  "position.clear": "Take the position off",
  "position.cleared": "Position taken off.",
  "nagpra.settings.tab": "NAGPRA tools",
  "nagpra.settings.title": "NAGPRA tools",
  "nagpra.settings.help":
    "Mark records as possibly NAGPRA-related, keep their handling instructions, and record the consulting parties' consents. Most historical societies hold no such items, so the tools are off until you need them. Seeing and changing marks takes a custom role with the NAGPRA permissions.",
  "nagpra.settings.on": "The NAGPRA tools are on.",
  "nagpra.settings.off": "The NAGPRA tools are off.",
  "nagpra.settings.marks_stay":
    "Turning the tools off hides them; a marked record still never shows on a public site, and stays refused for exhibitions and loans without a consent.",
  "nagpra.settings.turn_on": "Turn the NAGPRA tools on",
  "nagpra.settings.turn_off": "Turn the NAGPRA tools off",
  "nagpra.settings.system_managers": "Only a system manager turns the NAGPRA tools on or off.",
  "nagpra.category.human_remains": "Human remains",
  "nagpra.category.associated_funerary_object": "Associated funerary object",
  "nagpra.category.unassociated_funerary_object": "Unassociated funerary object",
  "nagpra.category.sacred_object": "Sacred object",
  "nagpra.category.cultural_patrimony": "Object of cultural patrimony",
  "nagpra.category.undetermined": "Undetermined",
  "nagpra.use.exhibition": "exhibition",
  "nagpra.use.loan": "loan",
  "nagpra.use.access": "access",
  "nagpra.use.research": "research",
  "nagpra.use.photography": "photography",
  "nagpra.record.title": "NAGPRA",
  "nagpra.record.help":
    "A record marked possibly NAGPRA-related is never public, and its exhibitions, loans and moves for research or photography wait for a recorded consent. This is not legal advice: your staff and the consulting parties decide what the law requires.",
  "nagpra.record.handling_title": "Handling instructions",
  "nagpra.record.not_marked": "This record isn't marked possibly NAGPRA-related.",
  "nagpra.record.marked": "Marked possibly NAGPRA-related: {category}.",
  "nagpra.record.handling": "Handling instructions:",
  "nagpra.record.note": "Staff note:",
  "nagpra.record.category": "Category",
  "nagpra.record.choose": "Choose a category",
  "nagpra.record.mark": "Mark possibly NAGPRA-related",
  "nagpra.record.save": "Save the mark",
  "nagpra.record.unmark": "Take the mark off",
  "nagpra.record.saved": "Saved.",
  "nagpra.consent.title": "Consents",
  "nagpra.consent.help":
    "What the consulting parties agreed to, recorded as they gave it. A consent is never changed: withdraw it and record a new one.",
  "nagpra.consent.none": "No consent is recorded, so nothing is allowed yet.",
  "nagpra.consent.given": "gave consent on {day} for {uses}.",
  "nagpra.consent.ends": "Its last day is {day}.",
  "nagpra.consent.withdrawn": "Withdrawn: {reason}",
  "nagpra.consent.not_in_force": "Not in force today.",
  "nagpra.consent.in_force": "In force today for {uses}.",
  "nagpra.consent.withdraw": "Withdraw the consent from {parties} (it can’t be undone)",
  "nagpra.consent.reason": "Why it is withdrawn",
  "nagpra.record.handling_unreadable": "The handling instructions could not be read: {problem}",
  "nagpra.consent.parties": "Consulting parties who gave it (one a line)",
  "nagpra.consent.given_on": "Day it was given",
  "nagpra.consent.uses": "What it allows",
  "nagpra.consent.conditions": "Conditions",
  "nagpra.consent.ends_on": "Last day (leave empty for none)",
  "nagpra.consent.record": "Record the consent",
  "page_text.asked":
    "{count, plural, =0 {Nothing to ask for: every file is read, waiting or being checked.} one {# file asked for. The background job reads everything waiting in {time}.} other {# files asked for. The background job reads everything waiting in {time}.}}",
  "page_text.button": "Read the text of every file not read yet",
  "page_text.every_site": "Every site",
  "saved_pages.clear": "Clear saved pages",
  "saved_pages.cleared": "Cleared. Each page is saved again when someone next visits it.",
  "saved_pages.count":
    "{count, plural, =0 {No page is saved now.} one {# page is saved now.} other {# pages are saved now.}}",
  "saved_pages.lead":
    "The web server keeps finished copies of your public pages, so visitors get them at once. A copy is thrown away as soon as anything is changed in Oculus, and after six hours at most. Signed-in people, password-protected sites and pages with a form never use one.",
  "saved_pages.off": "Saved pages are off, so Oculus makes every page as it is asked for.",
  "saved_pages.server_off":
    "Saved pages are turned off on the server itself (OCULUS_PAGE_COPIES=off in its settings file).",
  "saved_pages.title": "Saved pages",
  "saved_pages.turn_off": "Turn off",
  "saved_pages.turn_on": "Turn on",
  "saved_pages.turned_off": "Turned off.",
  "saved_pages.turned_on": "Turned on.",
  "page_text.include_stopped": "Also try the files that stopped again",
  "page_text.lead":
    "The words on scanned pages and in PDFs are read by machine so searches can find them. A file is read soon after it is added. Files added before this existed, or whose reading stopped, wait until someone asks. Pages a person has checked are never changed.",
  "page_text.switch": "Read the words on scanned pages and in PDFs",
  "page_text.switch_help":
    "When this is off, no file is read. Files added meanwhile wait their turn, and text already read stays and can still be searched.",
  "page_text.switch_save": "Save",
  "page_text.switch_saved": "Saved.",
  "page_text.switch_title": "Reading by machine",
  "page_text.off": "Reading is turned off, so files wait until it is turned on again.",
  "page_text.server_off":
    "Reading is turned off on the server itself (OCULUS_OCR=off in its settings file), so it stays off whatever is chosen here.",
  "page_text.not_clean":
    "{count, plural, one {# file} other {# files}} can't be read until a virus scan finds {count, plural, one {it} other {them}} clean",
  "page_text.not_permitted": "Only system managers can see this.",
  "page_text.nothing": "Nothing to ask for: every file is read, waiting, or has stopped.",
  "page_text.progress": "How far the reading has got",
  "page_text.read": "{count, plural, one {# file} other {# files}} read",
  "page_text.site": "Site",
  "page_text.stopped.failed":
    "{count, plural, one {# file} other {# files}} stopped: reading failed several times",
  "page_text.stopped.no_language":
    "{count, plural, one {# file} other {# files}} stopped: none of the site's languages can be read on this server",
  "page_text.stopped.timeout":
    "{count, plural, one {# file} other {# files}} stopped: reading took too long",
  "page_text.stopped.too_large":
    "{count, plural, one {# file} other {# files}} stopped: too large to read by machine",
  "page_text.stopped.unreadable":
    "{count, plural, one {# file} other {# files}} stopped: the machine couldn't read {count, plural, one {it} other {them}}",
  "page_text.stopped_files": "Files that stopped ({count, number})",
  "page_text.stopped_more": "Only the first {count, number} are listed.",
  "page_text.time.days": "about {count, plural, one {# day} other {# days}}",
  "page_text.time.hours": "about {count, plural, one {# hour} other {# hours}}",
  "page_text.time.minutes": "about {count, plural, one {# minute} other {# minutes}}",
  "page_text.title": "Page text",
  "page_text.unread": "{count, plural, one {# file} other {# files}} not read yet",
  "page_text.waiting":
    "{count, plural, one {# file} other {# files}} waiting, {time} at the usual pace",
  "page_text.waiting_none": "No files waiting",
  "page_text.why.failed": "reading failed several times",
  "page_text.why.no_language": "none of the site's languages can be read on this server",
  "page_text.why.timeout": "reading took too long",
  "page_text.why.too_large": "too large to read by machine",
  "page_text.why.unreadable": "the machine couldn't read it",
  "page_text.would":
    "This asks for {count, plural, one {# file} other {# files}}. With what is waiting, the background job needs {time}. Pages added or asked for one at a time are still read first.",
  "newspaper_import.tab": "Newspaper batches",
  "newspaper_import.title": "Import newspaper batches",
  "newspaper_import.lead":
    "Brings in newspaper issues from NDNP or CCS batches copied to the server: each paper as a title, each issue filed under it with its pages in order, and each page's ALTO text kept as its text, read by machine. Everything comes in as a draft. Importing a batch again only adds what is missing.",
  "newspaper_import.loading": "Loading…",
  "newspaper_import.not_permitted":
    "Only system managers and this site's managers can import newspaper batches.",
  "newspaper_import.not_configured":
    "The import isn't set up on this server. Whoever runs it sets OCULUS_NEWSPAPER_DIR to a folder with room for the batches, copies each batch into a folder of its own under the organization's folder there, then restarts Oculus.",
  "newspaper_import.folder_in_files":
    "The import can't be used: OCULUS_NEWSPAPER_DIR names a folder inside the files folder, or one that holds it. Whoever runs the server chooses a folder of its own, moves the batches there, then restarts Oculus.",
  "newspaper_import.none": "No batches have been copied to the server yet.",
  "newspaper_import.languages": "The text's languages",
  "newspaper_import.languages_help": "Three-letter codes joined with +, such as eng or eng+spa.",
  "newspaper_import.run": "Import {batch} into {site}",
  "newspaper_import.into": "Import into",
  "newspaper_import.choose": "Choose a site",
  "newspaper_import.report": "Download the report for {batch}",
  "newspaper_import.reauth": "To import a newspaper batch",
  "newspaper_import.site_required": "Choose the site the newspapers come into first.",
  "newspaper_import.job.progress": "Importing {batch}: {done, number} of {total, number} issues",
  "newspaper_import.job.stop": "Stop",
  "newspaper_import.job.stopping": "Stopping…",
  "newspaper_import.job.done": "{batch}: done.",
  "newspaper_import.job.stopped": "{batch}: stopped. Import it again to carry on.",
  "newspaper_import.job.failed": "{batch}: it stopped early ({code}).",
  "newspaper_import.job.some_failed":
    "{batch}: done, but {failed, plural, one {# issue wasn't} other {# issues weren't}} imported. The report says why.",
  "newspaper_import.job.templates_missing":
    "{batch}: the Newspaper title and Newspaper issue templates aren't there yet. A system manager adds them (or imports a batch first).",
  // The record editor's tabs (S-620).
  "records.tabs.label": "Parts of this record",
  "records.view_public.view": "View on public site",
  "records.view_public.blocked":
    "Your browser didn't open a new tab. Allow new tabs for this site, then try again.",
  "records.view_public.draft": "Not on the public site: this record is a draft.",
  "records.view_public.ready_for_review":
    "Not on the public site yet: this record is waiting for review.",
  "records.view_public.withdrawn": "Not on the public site: this record is unpublished.",
  "records.view_public.no_site": "Not on a public site: this record belongs to no site.",
  "records.view_public.no_public_address": "This record's site has no public address yet.",
  "records.view_public.no_mapping":
    "Published, but no public site shows it: its template has no Dublin Core mapping.",
  "records.view_public.not_shown":
    "Published, but its access settings, rights or donation papers keep it off the public site.",
  "records.view_public.unsaved":
    "The public page shows the last published version, without your unsaved changes.",
  "records.view_public.pending":
    "The public page shows the last published version. A change is waiting for approval.",
  "records.tabs.details": "Details",
  "records.tabs.files": "Files",
  "records.tabs.care": "Storage and care",
  "records.tabs.access": "Rights and access",
  "records.tabs.donation": "Gift and deed",
  "records.tabs.workflow": "Work and sharing",
  "records.tabs.nothing": "Nothing here for this record yet.",
  "records.tabs.history": "History",
  "records.tabs.unsaved": "{tab}, unsaved changes",
  "records.tabs.text": "Text",
  "records.panel.open": "Open",
  "records.panel.close": "Close",
  "records.panel.open_one": "Open {title}",
  "records.panel.close_one": "Close {title}",
  "records.panel.none": "None",
  "records.panel.count": "{count, plural, =0 {None} other {#}}",
  "records.panel.not_shared": "Not shared",
  "records.panel.hidden": "Hidden from the public",
  "records.panel.not_hidden": "Not hidden",
  "records.panel.nothing_set": "Nothing set here",
  "records.panel.set_here": "Set for this record",
  "records.lines.change": "Edit",
  "records.lines.change_field": "Edit {field}",
  "records.lines.add_field": "Add {field}",
  "records.lines.empty": "Nothing recorded yet for",
  "records.lines.needed": "Not filled in yet (required)",
  "records.lines.inherited": "{value} (from the unit above)",
  "records.lines.open_all": "Open every field",
  "records.lines.as_lines": "Show the fields as lines",
  "records.lines.show_all": "Show all of it",
  "records.lines.show_less": "Show less",
  "records.lines.title": "Title",
  "records.lines.level": "Level",
  "records.lines.filed_under": "Filed under",
  "records.lines.filed_in": "Filed in collection",
  "records.lines.file_type": "File type",
  "records.lines.scan_of": "Scan of",
  "records.lines.coordinates": "Coordinates",
  "records.lines.unsaved": "{count, plural, one {# change} other {# changes}} not saved yet",
  "records.lines.take_off": "Take {value} off {field}",
  "records.lines.done": "Done",
  "records.lines.done_with": "Done with {field}",
  "records.lines.cancel_field": "Cancel the changes to {field}",
  "records.more": "More",
  "printing.close": "Close printing",
  "records.flow.label": "Its pictures",
  "records.flow.of": "{at} of {count}",
  "records.flow.previous": "Previous picture",
  "records.flow.next": "Next picture",
  "records.flow.show": "Show {title}",
  "records.flow.turn": "Turn",
  "records.photos.open_large": "Open large",
  "records.photos.open_named": "Open {title} large",
  "records.photos.none": "{title} has no picture to show.",
  "records.photos.all": "All its pictures",
  "records.facts.label": "Key facts",
  "records.facts.where": "Where it is",
  "records.facts.no_place": "No place recorded",
  "records.facts.filed_in": "Filed in",
  "records.facts.a_collection": "Another record",
  "records.facts.public_may": "What the public may do",
  "records.facts.no_rights": "Not said yet",
  "records.facts.who_sees": "Who can see it",
  "records.facts.everyone": "Everyone, on the public site",
  "records.facts.not_public": "Not the public",
  "records.facts.condition": "Condition",
  "records.facts.never_checked": "Never checked",
  "records.facts.checked": "{condition}, checked {when}",
  "records.facts.gift": "Gift",
  "records.facts.no_gift": "Not linked to a gift",
  "records.facts.deed": "Deed: {status}",
  "records.tabs.parts": "What is in it",
  "records.tabs.aid": "Finding aid",
  "records.tabs.related": "Related people",
  "records.tabs.used": "Records that use it",
  "records.tabs.donor": "Donor and contact",
  "records.back.names": "Names and places",
  "records.back.collections": "Collections",
  "records.facts.lived": "Dates",
  "records.facts.dates": "Dates",
  "records.facts.description": "Description status",
  "records.facts.inside": "Inside",
  "records.facts.address": "Address",
  "records.facts.on_map": "On the map",
  "records.facts.not_set": "No position yet",
  "records.facts.not_recorded": "Not recorded",
  "records.facts.part_of": "Part of",
  "records.facts.related": "Related people",
  "records.facts.used_on": "Named on",
  "records.facts.records": "{count, plural, =0 {No record} one {# record} other {# records}}",
  "records.facts.holds": "Holds",
  "records.facts.length": "Length",
  "records.facts.captions": "Captions",
  "records.facts.none_yet": "None yet",
  "records.facts.more": "{count, plural, one {# more} other {# more}}",
  "records.facts.file": "File",
  "records.recording.label": "The recording",
  "records.recording.captions": "Captions and transcript",
  "records.text.title": "Text of the pages",
  "records.text.files": "Files with pages",
  "records.text.no_files": "This record has no page images or PDFs.",
  "records.text.read_all": "Read the text of every file here",
  "records.text.read_all.asked":
    "{count, plural, one {# file waits} other {# files wait}} to be read by machine.",
  "records.text.read_all.more":
    "{count, plural, one {# file waits} other {# files wait}} to be read by machine. {left} more not read yet: press again once these are read.",
  "records.text.read_all.none": "Every file here has text or is already waiting to be read.",
  "records.text.state.not_read": "Not read",
  "records.text.state.waiting": "Waiting",
  "records.text.state.machine": "Read by machine",
  "records.text.state.checked": "Checked",
  "records.text.state.problem": "Problem",
  // Use of collections (S-616).
  "admin.uses.title": "Use of collections",
  "admin.uses.lead":
    "Research visits, class and group visits, photography and filming, handling for events and reproduction requests at this site: the calendar of booked visits, and the yearly counts for grant reports.",
  "admin.uses.not_here":
    "Only people who may view this site's whole catalog see its uses of the collection.",
  "admin.uses.loading": "Loading…",
  "admin.uses.previous": "Previous month",
  "admin.uses.next": "Next month",
  "admin.uses.this_month": "This month",
  "admin.uses.month_nav": "Which month",
  "admin.uses.calendar": "Calendar of {month}",
  "admin.uses.none_this_month": "No uses of the collection booked or recorded in {month}.",
  "admin.uses.list": "Uses in {month}",
  "admin.uses.col.day": "Day",
  "admin.uses.col.kind": "Kind",
  "admin.uses.col.status": "Status",
  "admin.uses.col.people": "People or groups",
  "admin.uses.col.objects": "Objects",
  "admin.uses.col.summary": "Summary",
  "admin.uses.col.visitors": "People",
  "admin.uses.change": "Change",
  "admin.uses.change_one": "Change the {kind} on {day}",
  "admin.uses.record": "Record a use",
  "admin.uses.more": "There are more uses this month than one page shows; the first are listed.",
  "admin.uses.kind.research_visit": "Research visit",
  "admin.uses.kind.group_visit": "Class or group visit",
  "admin.uses.kind.photography_filming": "Photography or filming",
  "admin.uses.kind.event_handling": "Handling for an event",
  "admin.uses.kind.reproduction_request": "Reproduction request",
  "admin.uses.status.requested": "Requested",
  "admin.uses.status.booked": "Booked",
  "admin.uses.status.done": "Done",
  "admin.uses.status.cancelled": "Cancelled",
  "admin.uses.form.new": "Record a use of the collection",
  "admin.uses.form.change": "Change this use",
  "admin.uses.form.kind": "Kind of use",
  "admin.uses.form.status": "Status",
  "admin.uses.form.status_help":
    "A use that didn't happen is cancelled, never deleted, so the yearly counts stay true.",
  "admin.uses.form.date": "Day (YYYY-MM-DD)",
  "admin.uses.form.summary": "What was asked for or done",
  "admin.uses.form.people": "People or groups",
  "admin.uses.form.people_help": "Their contact details stay on their records.",
  "admin.uses.form.find_person": "Find a person, family or organization",
  "admin.uses.form.objects": "Objects used or asked for",
  "admin.uses.form.find_object": "Find an object",
  "admin.uses.form.visitors": "How many people took part",
  "admin.uses.form.rules": "The reading-room rules were accepted",
  "admin.uses.form.remove": "Remove {title}",
  "admin.uses.form.none_people": "No one named yet.",
  "admin.uses.form.none_objects": "No objects yet.",
  "admin.uses.form.save": "Save",
  "admin.uses.form.close": "Close without saving",
  "admin.uses.form.saved": "Saved.",
  "admin.uses.form.stale":
    "Someone else changed this use since you opened it. Nothing was overwritten: close it and open it again.",
  "admin.uses.form.from_request": "Booked from a research request.",
  "admin.uses.unseen": "A record you can't see",
  "admin.uses.rules_accepted": "rules accepted",
  "admin.uses.counts": "Yearly counts for grant reports",
  "admin.uses.counts_lead":
    "Finished uses only: booked and cancelled ones are not counted. People is the number who took part; objects are counted once a year for each kind.",
  "admin.uses.counts.year": "Year",
  "admin.uses.counts.uses": "Uses",
  "admin.uses.counts.people": "People",
  "admin.uses.counts.objects": "Different objects",
  "admin.uses.counts.none": "No finished uses yet.",
  "admin.uses.download": "Download the counts as CSV",
  "admin.uses.book.open": "Book a visit",
  "admin.uses.book.title": "Book a research visit",
  "admin.uses.book.lead":
    "Choose the day and the person's record (in Authorities); what they asked becomes the visit's summary. Their email and phone number stay on this request and on their record.",
  "admin.uses.book.person": "The person's record",
  "admin.uses.book.done": "Booked as a research visit on {day}.",
  "admin.uses.book.already": "This request is already a booked visit.",
  "admin.uses.book.open_uses": "Open Use of collections",
  "admin.uses.book.save": "Book the visit",
  // What objects are already booked for, and what is due a second look (S-634).
  "bookings.title": "Already booked on these days",
  "bookings.lead": "You can still save. Check with whoever made the other booking first.",
  "bookings.line": "{object}: {what}, {days}",
  "bookings.kind.use": "a use of the collection",
  "bookings.kind.exhibition": "in an exhibition",
  "bookings.kind.loan": "on a loan out",
  "bookings.kind.reading_room": "asked for in the reading room",
  "bookings.days": "{from} to {until}",
  "bookings.open": "from {from}, no end yet",
  "bookings.unchecked": "Oculus couldn't check whether these are already booked.",
  "care_due.title": "Due a second look",
  "care_due.lead":
    "Objects whose treatment said to look at them again, and objects due a new valuation. A newer treatment or valuation takes an object off the list.",
  "care_due.within": "Due within",
  "care_due.within_past": "Past their day",
  "care_due.within_days": "{count, plural, one {# day} other {# days}}",
  "care_due.within_year": "A year",
  "care_due.object": "Object",
  "care_due.day": "Due",
  "care_due.past": "Past its day",
  "care_due.untitled": "Untitled",
  "care_due.treatments": "Treatments to look at again",
  "care_due.treatments_none": "No treatments are due a second look.",
  "care_due.treatment_status": "Treatment",
  "care_due.valuations": "Objects to value again",
  "care_due.valuations_none": "No valuations are due.",
  "care_due.last_valued": "Last valued",
  "care_due.more": "More are due than fit on one list; the soonest are shown.",
  "care_due.not_permitted": "You need to view records on a site to see this.",
  // Recurring care (S-555).
  "care.title": "Care schedule",
  "care.lead":
    "Care that repeats: oiling leather, changing silica gel, checking frames. Staff only.",
  "care.not_here": "You can't see this site's care schedule: you need to view all its records.",
  "care.panel": "Recurring care",
  "care.none_here": "No recurring care is set up here.",
  "care.site": "Which site looks after it",
  "care.add": "Add recurring care",
  "care.saved": "Saved.",
  "care.for": "What it is for",
  "care.for.record": "An object or unit",
  "care.for.place": "A box, shelf or room",
  "care.form.what": "What is done",
  "care.form.what_help": "One line, such as: Oil the leather.",
  "care.form.instructions": "How (optional)",
  "care.form.every": "Every how many months",
  "care.form.next_due": "Next due (YYYY-MM-DD)",
  "care.form.who": "Who does it",
  "care.form.save": "Save",
  "care.anyone": "Anyone",
  "care.yours": "Yours",
  "care.state.overdue": "Overdue since {when}",
  "care.state.soon": "Due {when}",
  "care.state.later": "Next due {when}",
  "care.stopped": "Stopped",
  "care.every": "{count, plural, one {every month} other {every # months}}",
  "care.last_done": "last done {when}",
  "care.reminded": "staff reminded {when}",
  "care.mark_done": "Mark done",
  "care.mark_done_one": "Mark done: {what}",
  "care.change": "Change",
  "care.change_one": "Change: {what}",
  "care.stop": "Stop doing this",
  "care.start_again": "Start again",
  "care.history": "Times done",
  "care.history_one": "Times done: {what}",
  "care.never_done": "Not done yet.",
  "care.done_line": "{when}, {who}",
  "care.wrote_check": "condition check written",
  "care.wrote_treatment": "treatment written",
  "care.done.on": "Day it was done (YYYY-MM-DD)",
  "care.done.note": "Note (optional)",
  "care.done.entry": "Also write on the record",
  "care.done.entry_help":
    "A condition check says how you found it. A finished treatment needs the permission to publish the record.",
  "care.done.save": "Save as done",
  "care.entry.none": "Nothing more",
  "care.entry.good": "Condition check: good",
  "care.entry.fair": "Condition check: fair",
  "care.entry.needs_conservation": "Condition check: needs conservation",
  "care.entry.treatment": "Finished treatment",
  "care.due_now": "Overdue and due soon",
  "care.nothing_due": "Nothing is due in the next two weeks.",
  "care.later": "Later, and stopped",
  "care.none_later": "Nothing else is set up.",
  "care.more": "There is more than one list can show: only the first are here.",
  "care.due.title":
    "{count, plural, one {# care task is due} other {# care tasks are due}}{overdue, plural, =0 {} other {, # overdue}}",
  "care.due.line": "{what}: {target} ({when})",
  "care.due.link": "Open the care schedule",
  "care.remind.title": "Remind staff",
  "care.remind.lead":
    "Emails the person each task names, or everyone who may do it when it names nobody. Each task again only after a week.",
  "care.remind.note": "A note for the reminder (optional)",
  "care.remind.send": "Email reminders",
  "care.remind.sent":
    "{sent, plural, =0 {No one was emailed} one {# person emailed} other {# people emailed}} about {reminded, plural, =0 {nothing} one {# task} other {# tasks}}; {skipped, plural, =0 {none left out} other {# left out}}.",
  "care.remind.no_mail": "Not sent: Oculus has no email set up.",
  "care.stale":
    "Someone else changed this since you opened it. Close it, look again, then change it.",
  // A record's condition and what it needs (S-632).
  "condition.title": "Condition",
  "condition.fit.fit": "Its latest check says it is fit to move.",
  "condition.fit.unfit": "Its latest check says it is not fit to move. Ask before you move it.",
  "condition.fit.stale": "Its latest check is over a year old: check it before you move it.",
  "condition.fit.unchecked": "Its condition was never checked: check it before you move it.",
  "condition.needs.hazards": "Hazards",
  "condition.needs.handling": "Handling",
  "condition.needs.packing": "Packing",
  "condition.needs.storage": "Storage",
  "condition.needs.display": "Display",
  "condition.needs.change": "Change what it needs",
  "condition.needs.history": "{count} saved versions of what it needs",
  "condition.next": "Next condition check (YYYY-MM-DD)",
  "condition.next_help":
    "Optional. It shows as due two weeks before, until a check is made. Then give the next day.",
  "condition.planned.none": "No condition check is planned.",
  "condition.planned.overdue": "A condition check is overdue since {when}.",
  "condition.planned.soon": "A condition check is due on {when}.",
  "condition.planned.later": "The next condition check is on {when}.",
  "condition.checks": "Condition checks",
  "condition.checks_due": "Condition checks due",
  "condition.checks_later": "Condition checks planned",
  "condition.last_check": "last checked {when}",
  "condition.is.good": "Good",
  "condition.is.fair": "Fair",
  "condition.is.needs_conservation": "Needs conservation",
  "condition.reason.routine": "Routine",
  "condition.reason.entry": "On arrival",
  "condition.reason.audit": "Audit or inventory",
  "condition.reason.loan_out": "Before a loan out",
  "condition.reason.loan_in": "On a loan in",
  "condition.reason.loan_return": "Back from a loan",
  "condition.reason.exhibition": "For an exhibition",
  "condition.reason.move": "For a move",
  "condition.reason.conservation": "For conservation",
  "condition.reason.damage": "Damage",
  "condition.reason.other": "Another reason",
  "condition.check.one": "Condition check",
  "condition.check.add": "Add a condition check",
  "condition.check.on": "Day it was checked (YYYY-MM-DD)",
  "condition.check.by": "Who checked it",
  "condition.check.found": "Condition",
  "condition.check.reason": "Why it was checked",
  "condition.check.fit": "Fit to move",
  "condition.check.fit_follows": "As its condition says",
  "condition.check.fit_yes": "Fit to move",
  "condition.check.fit_no": "Not fit to move",
  "condition.check.note": "What was found (optional)",
  "condition.check.save": "Save the check",
  "condition.check.line": "{when}: {condition} · {reason} · {who}",
  "condition.check.loan": "Its loan",
  // Emergency planning (S-627).
  "emergency.title": "Emergency plan",
  "emergency.lead":
    "What to do, whom to call and what to save first in a fire, flood or storm. Staff only.",
  "emergency.not_here":
    "You can't see this site's emergency plan: you need to view all its records.",
  "emergency.none": "Nothing is written here yet.",
  "emergency.change": "Change the plan",
  "emergency.save": "Save the plan",
  "emergency.saved_by": "Plan last changed {when} by {who}.",
  "emergency.download": "Download the plan and salvage list (PDF)",
  "emergency.download_help":
    "Print it for the door and keep it on your phone: in an emergency there may be no network. Download it again when things change.",
  "emergency.steps": "What to do first",
  "emergency.steps_help": "One step on each line.",
  "emergency.row": "Row {n}",
  "emergency.remove_row": "Take off row {n}",
  "emergency.contacts": "Whom to call",
  "emergency.contacts.name": "Name",
  "emergency.contacts.role": "What they do",
  "emergency.contacts.phone": "Phone",
  "emergency.contacts.note": "Note",
  "emergency.contacts.add": "Add someone to call",
  "emergency.evacuation": "Where objects go",
  "emergency.evacuation.name": "Place",
  "emergency.evacuation.note": "Address, key, who to ask",
  "emergency.evacuation.add": "Add a place",
  "emergency.risks": "Risks",
  "emergency.risks.risk": "Risk",
  "emergency.risks.likelihood": "How likely",
  "emergency.risks.effect": "How bad",
  "emergency.risks.action": "What is done about it",
  "emergency.risks.add": "Add a risk",
  "emergency.level.low": "Low",
  "emergency.level.medium": "Medium",
  "emergency.level.high": "High",
  "emergency.risk_line": "How likely: {likelihood}. How bad: {effect}.",
  "emergency.assessed_on": "Day the risks were last assessed (YYYY-MM-DD)",
  "emergency.assessed": "Last assessed {when}",
  "emergency.copies": "Copies kept elsewhere",
  "emergency.copies.name": "Where",
  "emergency.copies.note": "What it holds, and how to get it",
  "emergency.copies.add": "Add a copy",
  "emergency.salvage": "What to save, by place",
  "emergency.salvage_help":
    "Set a salvage priority on the page of an object, a box, a shelf or a room. The most urgent places come first.",
  "emergency.salvage_none": "Nothing has a salvage priority yet.",
  "emergency.no_place": "No place recorded",
  "emergency.outside": "(not in the building)",
  "emergency.whole_place": "{priority}: everything in it.",
  "salvage.title": "In an emergency",
  "salvage.priority": "Salvage priority",
  "salvage.none": "No salvage priority",
  "salvage.1": "Save first",
  "salvage.2": "Save second",
  "salvage.3": "Save third",
  "salvage.note": "For whoever carries it (optional)",
  "salvage.change": "Change the salvage priority",
  // Damage and loss (S-628).
  "incidents.title": "Damage and loss",
  "incidents.lead":
    "What was damaged, lost or stolen, what was done about it, and who was told. Staff only.",
  "incidents.not_here": "You can't see this site's incidents: you need to view all its records.",
  "incidents.none": "No damage or loss is recorded.",
  "incidents.no_such": "There is no such incident you can see here.",
  "incidents.back": "Back to Damage and loss",
  "incidents.add": "Record damage or loss",
  "incidents.change": "Change this incident",
  "incidents.save": "Save the incident",
  "incidents.line":
    "{kind}, {when} · {status} · {objects, plural, one {# object} other {# objects}}",
  "incidents.untold": "{count, plural, one {# still to be told} other {# still to be told}}",
  "incidents.on_record": "Damage and loss",
  "incidents.unseen": "An object you can't see",
  "incidents.kind": "What it is",
  "incidents.kind.damage": "Damage",
  "incidents.kind.loss": "Loss",
  "incidents.kind.theft": "Theft",
  "incidents.status": "Open or closed",
  "incidents.status_help": "Close it when it is dealt with and everyone below has been told.",
  "incidents.status.open": "Open",
  "incidents.status.closed": "Closed",
  "incidents.summary": "What happened, in a line",
  "incidents.happened_on": "Day it happened or was found (YYYY-MM-DD)",
  "incidents.reported_by": "Reported by",
  "incidents.how_found": "How it was found",
  "incidents.cause": "Cause",
  "incidents.done": "What was done",
  "incidents.lessons": "What was learned",
  "incidents.objects": "Objects",
  "incidents.find_object": "Find an object to add",
  "incidents.take_off": "Take off {title}",
  "incidents.outcome": "What became of it",
  "incidents.outcome.damaged": "Damaged",
  "incidents.outcome.destroyed": "Destroyed",
  "incidents.outcome.missing": "Missing",
  "incidents.outcome.recovered": "Recovered",
  "incidents.outcome.unharmed": "Unharmed",
  "incidents.object_note": "Note about it (optional)",
  "incidents.told": "Who is told",
  "incidents.told_help":
    "Owners, lenders, insurers and the police. Add them now, and the day each was told when it is done.",
  "incidents.told_none": "No one is listed.",
  "incidents.told_row": "Person {n}",
  "incidents.told_remove": "Take off person {n}",
  "incidents.told.name": "Name",
  "incidents.told.as": "They are the",
  "incidents.told.on": "Day they were told (YYYY-MM-DD)",
  "incidents.told.note": "How, by whom, a case or claim number",
  "incidents.as.owner": "Owner",
  "incidents.as.lender": "Lender",
  "incidents.as.insurer": "Insurer",
  "incidents.as.police": "Police",
  "incidents.as.other": "Someone else",
  "incidents.add_told": "Add someone to tell",
  "incidents.add_lender": "Add the lender {lender} (loan {number})",
  "incidents.lenders": "On loan to you, and the lender isn't on the list to be told: {names}.",
  "incidents.not_told": "not told yet",
  "incidents.was_told": "told {when}",
  "incidents.history": "{count, plural, one {# saved version} other {# saved versions}}",
  "incidents.download": "Download the incident (PDF)",
  "incidents.pictures": "Pictures",
  "incidents.pictures_none": "Its record has no pictures. Add them on its page first.",
  "incidents.report.add": "Add a condition report",
  "incidents.report.add_one": "Add a condition report: {title}",
  "incidents.report.by": "Who checked it (you, if left empty)",
  "incidents.report.save": "Save the report",
  "incidents.report.line": "Condition report {when}, {who}: {condition}",
  "incidents.report.photos": "Pictures: {titles}",
  "incidents.police": "Description for the police",
  "incidents.police_one": "Description for the police: {title}",
  "incidents.police_help":
    "Under the headings of Object ID, the international standard police use. It starts from the record: add what is missing, above all marks and damage no other one has. Nothing typed here is kept: download it.",
  "incidents.police_print": "Download the description (PDF)",
  "incidents.object_id.type": "Type of object",
  "incidents.object_id.materials": "Materials and techniques",
  "incidents.object_id.measurements": "Measurements",
  "incidents.object_id.inscriptions": "Inscriptions and markings",
  "incidents.object_id.distinguishing": "Distinguishing features",
  "incidents.object_id.title": "Title",
  "incidents.object_id.subject": "Subject",
  "incidents.object_id.date": "Date or period",
  "incidents.object_id.maker": "Maker",
  "incidents.object_id.description": "Description",
  // Documentation plans, collections reviews and audits (S-633).
  "planning.title": "Plans, reviews and audits",
  "planning.lead":
    "What is still to be done, what the collection should keep, and whether the records are right. Staff only.",
  "planning.parts": "What to show",
  "planning.tab.plans": "Documentation plans",
  "planning.tab.reviews": "Collections reviews",
  "planning.tab.audits": "Audits",
  "planning.not_here":
    "You can't see this site's plans, reviews and audits: you need to view all its records.",
  "planning.stale":
    "Someone else changed this since you opened it. Close it, look again, then change it.",
  "planning.saved": "Saved.",
  "planning.save": "Save",
  "planning.change": "Change",
  "planning.change_one": "Change: {what}",
  "planning.note": "Note (optional)",
  "planning.nobody": "Nobody yet",
  "planning.starts": "First day (YYYY-MM-DD)",
  "planning.started": "started {when}",
  "planning.finished": "finished {when}",
  "planning.by": "{when}, {who}",
  "planning.deleted": "A deleted record",
  "planning.download": "Download as a spreadsheet file (CSV)",
  "planning.csv.title": "Title",
  "planning.csv.record": "Record ID",
  "planning.csv.note": "Note",
  "planning.csv.by": "Recorded by",
  "planning.procedure": "Procedure",
  "planning.procedure.object_entry": "Object entry",
  "planning.procedure.acquisition": "Acquisition and accessioning",
  "planning.procedure.location": "Location and movement",
  "planning.procedure.inventory": "Inventory",
  "planning.procedure.cataloguing": "Cataloging",
  "planning.procedure.object_exit": "Object exit",
  "planning.procedure.loans": "Loans",
  "planning.procedure.condition": "Condition checking",
  "planning.procedure.care": "Collections care",
  "planning.procedure.valuation": "Valuation",
  "planning.procedure.insurance": "Insurance",
  "planning.procedure.rights": "Rights",
  "planning.procedure.reproduction": "Reproduction",
  "planning.procedure.use": "Use of collections",
  "planning.procedure.review": "Collections review",
  "planning.procedure.audit": "Audit",
  "planning.procedure.other": "Something else",
  "planning.backlog": "Still to do",
  "planning.backlog.lead":
    "{count, plural, =0 {This site has no objects yet.} one {Counted now from this site's # object.} other {Counted now from this site's # objects.}}",
  "planning.backlog.what": "What is missing",
  "planning.backlog.count": "Objects",
  "planning.measure.no_accession": "No accession (borrowed objects and open intakes left out)",
  "planning.measure.no_place": "No storage place recorded",
  "planning.measure.never_inventoried": "Never in a finished inventory check",
  "planning.measure.no_number": "No ID number",
  "planning.measure.not_published": "Not published",
  "planning.measure.never_checked": "Condition never checked",
  "planning.measure.no_picture": "No picture or file",
  "planning.measure.never_reviewed": "Never in a collections review",
  "planning.plan.add": "Add a documentation plan",
  "planning.plan.name": "The plan's name",
  "planning.plan.objectives": "Objectives",
  "planning.plan.objectives_help": "What the plan is meant to achieve, and why.",
  "planning.plan.ends": "Last day (optional)",
  "planning.plan.from": "from {from}",
  "planning.plan.from_to": "{from} to {to}",
  "planning.plan.closed": "closed",
  "planning.plan.close": "Save and close the plan",
  "planning.plan.open_again": "Save and open it again",
  "planning.plan.change": "Change the plan",
  "planning.plan.none": "No documentation plan yet.",
  "planning.projects_of": "Projects of {plan}",
  "planning.project.add": "Add a project",
  "planning.project.none": "No projects yet.",
  "planning.project.name": "The project's name",
  "planning.project.measure": "What it works down",
  "planning.project.measure_help":
    "Choose one of the counts above to have its progress read from the records.",
  "planning.project.by_hand": "I'll enter the number done",
  "planning.project.target": "Target",
  "planning.project.target_help":
    "With a count above, the number to come down to (0 for all done). Otherwise, how many to do.",
  "planning.project.done_count": "Number done so far",
  "planning.project.owner": "Who looks after it",
  "planning.project.due": "Due (optional)",
  "planning.project.state": "Where it is",
  "planning.state.planned": "Planned",
  "planning.state.under_way": "Under way",
  "planning.state.done": "Done",
  "planning.state.dropped": "Dropped",
  "planning.progress.percent": "{percent}%",
  "planning.progress.by_hand": "{done} of {target} done",
  "planning.progress.counted": "{now} left, from {start}, aiming for {target}",
  "planning.due": "due {when}",
  "planning.review.lead":
    "Score objects on criteria you choose, and recommend what to do with each. Nothing happens to a record until someone acts on it.",
  "planning.review.add": "Start a collections review",
  "planning.review.none": "No collections review yet.",
  "planning.review.back": "All collections reviews",
  "planning.review.name": "The review's name",
  "planning.review.method": "Method",
  "planning.review.method_help": "Which objects, who scores them and how.",
  "planning.review.criteria": "Criteria",
  "planning.review.criteria_help":
    "One a line, each with its highest score, such as: Relevance to our mission = 5",
  "planning.review.recommendations": "Overall recommendations",
  "planning.review.recommendation": "Recommendation",
  "planning.review.recommendation_help":
    "Recommending deaccession doesn't start one: that needs its own approval.",
  "planning.review.counts": "{keep} to keep, {conserve} to conserve, {deaccession} to deaccession",
  "planning.review.score": "{label} (0 to {max})",
  "planning.review.total": "Total",
  "planning.review.total_of": "{got} of {most}",
  "planning.review.add_result": "Review an object or unit",
  "planning.review.save_result": "Save the result",
  "planning.review.record": "The object or unit",
  "planning.review.reviewed_on": "Day reviewed",
  "planning.review.results": "Results",
  "planning.review.no_results": "Nothing reviewed yet.",
  "planning.review.change_or_finish": "Change or finish the review",
  "planning.review.finish": "Save and finish for good",
  "planning.recommend.keep": "Keep",
  "planning.recommend.conserve": "Conserve",
  "planning.recommend.deaccession": "Deaccession",
  "planning.audit.lead":
    "Check a sample of records against the real thing. Nobody checks their own work.",
  "planning.audit.add": "Start an audit",
  "planning.audit.none": "No audit yet.",
  "planning.audit.back": "All audits",
  "planning.audit.name": "The audit's name",
  "planning.audit.area": "What is checked",
  "planning.audit.area_help": "Whoever did this work on a record can't be the one who checks it.",
  "planning.area.catalog": "The catalog entry",
  "planning.area.location": "Where it is",
  "planning.area.accession": "Its accession",
  "planning.area.condition": "Its condition",
  "planning.audit.scope": "Scope: what the audit covers, and why",
  "planning.audit.sample_size": "How many records to draw at random",
  "planning.audit.sample_help":
    "1 to 500, from this site's objects and units that have something of this kind to check.",
  "planning.audit.choose": "Or choose the records yourself",
  "planning.audit.at_random": "None chosen: the sample is drawn at random.",
  "planning.audit.start": "Start the audit",
  "planning.audit.random_of": "{count} drawn at random from {from}",
  "planning.audit.chosen": "{count, plural, one {# record chosen} other {# records chosen}}",
  "planning.audit.started_by": "started by {who}",
  "planning.audit.under_way": "under way",
  "planning.audit.counts":
    "{pending} to check, {right} right, {discrepancies} wrong ({open} still to fix)",
  "planning.audit.own_work":
    "The audit can finish once every record is checked. Records you worked on need someone else.",
  "planning.audit.sample": "The sample",
  "planning.audit.outcome": "Result",
  "planning.audit.finding": "What is wrong",
  "planning.audit.findings": "Findings",
  "planning.audit.checked_by": "Checked by",
  "planning.audit.finish": "Finish the audit",
  "planning.outcome.pending": "To check",
  "planning.outcome.right": "Right",
  "planning.outcome.discrepancy": "Wrong",
  "planning.audit.mark_right": "{what} is right",
  "planning.audit.mark_wrong": "{what} is wrong",
  "planning.audit.undo": "Take back the check of {what}",
  "planning.audit.undo_short": "Take back",
  "planning.audit.mark_fixed": "Mark fixed: {what}",
  "planning.audit.mark_fixed_short": "Mark fixed",
  "planning.audit.fixed": "Fixed {when} by {who}.",
  "planning.audit.fixed_on": "Day it was fixed",
  "planning.audit.fix_note": "What was done (optional)",
  "inventory.csv_owner": "Owner",
  "inventory.owner.loan": "on loan from {name}",
  "inventory.owner.loan_unnamed": "on loan to us",
  "inventory.owner.intake": "left with us by {name}",
  "inventory.owner.intake_unnamed": "left with us, not ours yet",
  // Printing records (S-557).
  "printing.title": "Print",
  "printing.open": "Print this record",
  "printing.open_set": "Print this set",
  "printing.layout": "Layout",
  "printing.layout.sheet": "Full sheet, a page for each record",
  "printing.layout.card": "3 x 5 inch catalog cards, one for each record",
  "printing.layout.list": "Summary list with small pictures",
  "printing.staff": "Include staff details",
  "printing.staff_help":
    "Staff-only fields, where it is kept and its accession. Untick for a copy to hand out.",
  "printing.too_many":
    "Only the first {most} records of this set print. Make smaller sets to print the rest.",
  "printing.download": "Download the PDF",
  "printing.making": "Making the PDF…",
  // Reports shared outside Oculus (T-176b2).
  "report_share.title": "Shared outside Oculus",
  "report_share.lead":
    "A link that shows one report to someone without an account, such as a conservator, a lender or an insurer.",
  "report_share.start": "Share a report",
  "report_share.make": "Make the link",
  "report_share.shows":
    "The link shows this one report with its photographs, and lets them download it as a PDF. It never shows costs, valuations or staff notes. Anyone who has the link can open it.",
  "report_share.which": "Which report",
  "report_share.report": "{kind}, {on}",
  "report_share.kind.condition_check": "Condition check",
  "report_share.kind.treatment": "Treatment",
  "report_share.kind.assessment": "Assessment",
  "report_share.days": "Days it stays open (1 to 30)",
  "report_share.note": "Who it is for (optional)",
  "report_share.note_help": "For staff only. They don't see it.",
  "report_share.ready": "The link is ready. Copy it now: it is shown only this once.",
  "report_share.copy": "Copy the link",
  "report_share.copied": "Copied",
  "report_share.links": "Links",
  "report_share.open_until": "open until {when}",
  "report_share.expired": "expired {when}",
  "report_share.revoked": "revoked {when} by {who}",
  "report_share.made": "made {when} by {who}",
  "report_share.never_opened": "not opened yet",
  "report_share.opened":
    "{count, plural, one {opened once, {when}} other {opened # times, last {when}}}",
  "report_share.downloaded": "PDF downloaded",
  "report_share.revoke": "Revoke the link",
  "report_share.revoke_one": "Revoke the link: {what}",
  "report_share.revoke_title": "Revoke this link?",
  "report_share.revoke_help":
    "It stops working at once and can't be opened again. What they already saw or downloaded stays with them.",
  "report_share.allow_reply": "They can send recommendations and photographs back",
  "report_share.allow_reply_help":
    "What they send waits here until someone adds it to the record or dismisses it.",
  "report_share.takes_reply": "takes replies",
  "report_reply.title": "Sent back",
  "report_reply.sent": "sent {when}",
  "report_reply.waiting": "waiting for you to add or dismiss it",
  "report_reply.dismissed": "dismissed {when} by {who}",
  "report_reply.became.condition_check": "added as a condition check {when} by {who}",
  "report_reply.became.treatment": "added to the treatment {when} by {who}",
  "report_reply.became.assessment": "added as an assessment {when} by {who}",
  "report_reply.scanning": "{name}: waiting for its virus scan",
  "report_reply.infected": "{name}: a virus was found, so it isn't shown",
  "report_reply.accept": "Add to the record",
  "report_reply.accept_one": "Add to the record: from {who}",
  "report_reply.accept_title": "Add this to the record?",
  "report_reply.accept_help.condition_check":
    "It becomes a new condition check by the person who sent it.",
  "report_reply.accept_help.treatment":
    "The recommendations are added to the treatment. If the treatment is already completed or cancelled, they become a new assessment.",
  "report_reply.accept_help.assessment": "It becomes a new assessment by the person who sent it.",
  "report_reply.accept_photos":
    "{count, plural, one {The photograph becomes a draft picture of this record.} other {The # photographs become draft pictures of this record.}}",
  "report_reply.condition": "The condition they describe",
  "report_reply.condition.good": "Good",
  "report_reply.condition.fair": "Fair",
  "report_reply.condition.needs_conservation": "Needs conservation",
  "report_reply.dismiss": "Dismiss",
  "report_reply.dismiss_one": "Dismiss: from {who}",
  "report_reply.dismiss_title": "Dismiss this reply?",
  "report_reply.dismiss_help":
    "Nothing is added to the record. The words stay listed here; the photographs are removed.",
  // Rights records (S-629).
  "rights.title": "Rights and licenses",
  "rights.lead":
    "Who holds rights in your things, the permissions you were given and the licenses you gave. Staff only: this doesn't change the rights statement visitors see on a record.",
  "rights.not_here": "You can't see this site's rights records: you need to view all its records.",
  "rights.none": "No rights are recorded.",
  "rights.none_here": "No rights, permission or license is recorded for this.",
  "rights.none_now": "Nothing else is in force or asked for.",
  "rights.no_such": "There is no such rights record you can see here.",
  "rights.back": "Back to Rights and licenses",
  "rights.add": "Record a right or license",
  "rights.change": "Change this rights record",
  "rights.save": "Save the rights record",
  "rights.unseen": "A record you can't see",
  "rights.name": "{kind}: {party}",
  "rights.count": "{count, plural, one {# record} other {# records}}",
  "rights.until": "until {when}",
  "rights.show": "Show",
  "rights.show.all": "All of them",
  "rights.due": "Ending soon, or ended",
  "rights.now": "In force or asked for",
  "rights.closed": "Refused or ended",
  "rights.kind": "What it is",
  "rights.kind.right": "Right someone holds",
  "rights.kind.received": "Permission given to you",
  "rights.kind.granted": "License you gave",
  "rights.type": "Kind of right",
  "rights.type.copyright": "Copyright",
  "rights.type.moral": "Moral rights",
  "rights.type.performance": "Performer's rights",
  "rights.type.recording": "Sound recording or broadcast",
  "rights.type.database": "Database right",
  "rights.type.design": "Design right",
  "rights.type.trademark": "Trademark",
  "rights.type.publicity": "Privacy or publicity of a person shown",
  "rights.type.cultural": "Community or cultural rights",
  "rights.type.other": "Another right",
  "rights.holder": "Who holds it",
  "rights.holder.known": "Known",
  "rights.holder.unknown": "Not known yet",
  "rights.holder.not_found": "Looked for and not found",
  "rights.party.right": "Name of the holder",
  "rights.party.received": "Who gives the permission",
  "rights.party.granted": "Who the license is for",
  "rights.party_record": "Their record, if they have one",
  "rights.party_open": "Open the record of {title}",
  "rights.searches": "Searches for the holder",
  "rights.searches_help":
    "Keep where you looked, whom you asked and what came of it. To say a holder wasn't found, record at least one search.",
  "rights.search_row": "Search {n}",
  "rights.search_add": "Add a search",
  "rights.search_remove": "Take off search {n}",
  "rights.search.on": "Day of the search (YYYY-MM-DD)",
  "rights.search.where": "Where you looked, or whom you asked",
  "rights.search.result": "What came of it",
  "rights.objects": "Records it is about",
  "rights.find_object": "Find a record to add",
  "rights.take_off": "Take off {title}",
  "rights.starts_on": "First day (YYYY-MM-DD, optional)",
  "rights.ends_on": "Last day (YYYY-MM-DD, optional)",
  "rights.ends_on_help": "Leave it out if it has no set end.",
  "rights.starts": "First day",
  "rights.ends": "Last day",
  "rights.no_end": "No set end",
  "rights.remind_days": "Show it as ending this many days before",
  "rights.territory": "Where it holds",
  "rights.territory_help": "Leave it out for everywhere.",
  "rights.everywhere": "Everywhere",
  "rights.covers.right": "What the right covers",
  "rights.covers.received": "What you may do",
  "rights.covers.granted": "What they may do",
  "rights.terms": "Terms",
  "rights.credit": "Credit line it asks for",
  "rights.reference": "Contract, letter or license number",
  "rights.fee": "Fee",
  "rights.currency": "Currency (three letters, such as USD)",
  "rights.fee_paid_on": "Day it was paid (YYYY-MM-DD)",
  "rights.fee_paid": "paid {when}",
  "rights.fee_not_paid": "not paid yet",
  "rights.note": "Note",
  "rights.status": "Where it stands",
  "rights.status.asked": "Asked for",
  "rights.status.active": "In force",
  "rights.status.refused": "Refused",
  "rights.status.ended": "Ended",
  "rights.state.in_force": "In force",
  "rights.state.not_started": "Not begun yet",
  "rights.state.ending": "Ends {when}",
  "rights.state.expired": "Ended {when}",
  "rights.act.ending":
    "It ends soon. Renew it by changing its last day, or mark it ended when it is over.",
  "rights.act.expired":
    "Its last day has gone. Renew it by changing its last day, or mark it ended.",
  "rights.remind.lead":
    "Emails everyone who may change this site's records. Each one again only after a week.",
  "rights.remind.sent":
    "{sent, plural, =0 {No one was emailed} one {# person emailed} other {# people emailed}} about {reminded, plural, =0 {nothing} one {# rights record} other {# rights records}}; {skipped, plural, =0 {none left out} other {# left out}}.",
  "rights.history": "{count, plural, one {# saved version} other {# saved versions}}",
  "rights.due.title":
    "{count, plural, one {# right or license} other {# rights or licenses}} ending soon, or ended.",
  "rights.due.link": "Open Rights and licenses",
  // Reproductions (S-630).
  "copies.title": "Requests for copies",
  "copies.lead":
    "Who asked for pictures or copies of your things, what was answered, what it cost and what was sent. Staff only.",
  "copies.not_here":
    "You can't see this site's requests for copies: you need to view all its records.",
  "copies.no_such": "There is no such request you can see here.",
  "copies.none_open": "No request is waiting.",
  "copies.back": "Back to Requests for copies",
  "copies.add": "Record a request",
  "copies.change": "Change this request",
  "copies.save": "Save the request",
  "copies.cancel": "Cancel the request",
  "copies.ask_again": "Open it again",
  "copies.one": "Request by {requester}",
  "copies.unseen": "Something you can't see",
  "copies.open": "Waiting for an answer, copies or a fee",
  "copies.done": "Finished",
  "copies.count": "{count, plural, one {# record} other {# records}}",
  "copies.asked": "asked {when}",
  "copies.by": "needed by {when}",
  "copies.late": "late: needed by {when}",
  "copies.unpaid": "fee not paid yet",
  "copies.waits": "It waits for someone who may publish this site's records to approve it.",
  "copies.status.asked": "Asked",
  "copies.status.approved": "Approved",
  "copies.status.refused": "Refused",
  "copies.status.delivered": "Delivered",
  "copies.status.cancelled": "Cancelled",
  "copies.requester": "Who asked",
  "copies.requester_record": "Their record, if they have one",
  "copies.requester_open": "Open the record of {title}, where their contact details are",
  "copies.asked_on": "Day they asked (YYYY-MM-DD)",
  "copies.asked_label": "Asked on",
  "copies.needed_by": "Needed by (YYYY-MM-DD, optional)",
  "copies.needed_label": "Needed by",
  "copies.purpose": "What it is for",
  "copies.purpose.private_study": "Private study",
  "copies.purpose.education": "Teaching",
  "copies.purpose.publication": "A book, article or other publication",
  "copies.purpose.exhibition": "An exhibition",
  "copies.purpose.broadcast": "Film or broadcast",
  "copies.purpose.website": "A website",
  "copies.purpose.commercial": "Something for sale",
  "copies.purpose.in_house": "Our own use",
  "copies.purpose.other": "Something else",
  "copies.details": "More about it: the title, the publisher, how many will be made",
  "copies.items": "What is asked for",
  "copies.what": "What of it, and how: the front, page 3, a 300 dpi scan",
  "copies.find_item": "Find a record to add",
  "copies.take_off": "Take off {title}",
  "copies.no_rights":
    "No rights are recorded for these. Check who holds them before you approve it.",
  "copies.fee": "Fee",
  "copies.currency": "Currency (three letters, such as USD)",
  "copies.fee_paid_on": "Day the fee was paid (YYYY-MM-DD)",
  "copies.license": "License given for it",
  "copies.license_help": "Record the license under Rights and licenses first.",
  "copies.license_none": "None",
  "copies.license_open": "Open the license given for it",
  "copies.credit": "Credit line to use",
  "copies.note": "Note",
  "copies.answer": "Answer it",
  "copies.decision": "Conditions, or why it is refused",
  "copies.decision_help": "A refusal needs its reason.",
  "copies.decided_on": "Day it was answered (YYYY-MM-DD)",
  "copies.approve": "Approve",
  "copies.refuse": "Refuse",
  "copies.approved_label": "Approved",
  "copies.refused_label": "Refused",
  "copies.deliver": "Send the copies",
  "copies.files": "Your digital files of these records that were sent",
  "copies.reference_of": "Reference number of the copy of {title} (optional)",
  "copies.others": "Copies made for this request, one reference number a line",
  "copies.others_help": "For prints and files you don't keep here.",
  "copies.how": "How they were sent",
  "copies.delivered_on": "Day they were sent (YYYY-MM-DD)",
  "copies.mark_delivered": "Mark as delivered",
  "copies.delivered": "What was sent",
  "copy.title": "How this copy was made",
  "copy.none": "Nothing is said about who made this copy, or when.",
  "copy.change": "Change how this copy was made",
  "copy.save": "Save",
  "copy.maker": "Made by",
  "copy.maker_record": "Their record, if they have one",
  "copy.captured": "Made on",
  "copy.captured_on": "Day it was scanned or photographed (YYYY-MM-DD)",
  "copy.method": "How it was made",
  "copy.method.none": "Not said",
  "copy.method.scan": "Scan",
  "copy.method.photograph": "Photograph",
  "copy.method.photocopy": "Photocopy",
  "copy.method.microfilm": "Microfilm",
  "copy.method.audio": "Audio transfer",
  "copy.method.video": "Video or film transfer",
  "copy.method.three_d": "3D scan or model",
  "copy.method.replica": "Replica",
  "copy.method.other": "Another way",
  "copy.reference": "Its own reference number",
  "copy.rights_holder": "Who holds rights in the copy itself",
  "copy.rights_note": "About those rights",
  "copy.note": "Equipment, settings and anything else",
  // Terms and signatures at entry and exit, and returns due (S-631).
  "signing.title": "Signatures",
  "signing.none.intake": "Whoever left these things hasn't signed for them.",
  "signing.none.exit": "Whoever receives these things hasn't signed for them.",
  "signing.sign.intake": "Sign for what was left",
  "signing.sign.exit": "Sign for what was received",
  "signing.save_first":
    "Save any changes above first. Then hand over this screen: they read it and sign.",
  "signing.terms": "Terms",
  "signing.terms_accepted": "The terms they accepted",
  "signing.no_terms": "This site has no terms yet. Write them below the list of intakes.",
  "signing.agree.intake": "By signing, you confirm that you left what is listed above.",
  "signing.agree.exit": "By signing, you confirm that you received what is listed above.",
  "signing.agree.terms":
    "By signing, you confirm that you left what is listed above and accept these terms.",
  "signing.name": "Name of who signs",
  "signing.draw": "Sign in the box with a finger, a pen or the mouse.",
  "signing.pad": "Signature box",
  "signing.clear": "Clear",
  "signing.type_instead": "Type my name instead",
  "signing.draw_instead": "Draw my signature instead",
  "signing.type_name": "Your name, as your signature",
  "signing.typed": "Signed by typing: {name}",
  "signing.image": "Signature of {name}",
  "signing.needed": "Sign in the box, or type your name.",
  "signing.save": "Keep the signature",
  "signing.line": "Signed by {name} on {when}",
  "signing.taken_by": "with {name}",
  "signing.changed": "It was changed after they signed. Ask them to sign again.",
  "entry_terms.title": "What people accept when they leave things",
  "entry_terms.none":
    "Nothing yet. Write what you are liable for, what stays at the owner's risk, and what happens at the return day.",
  "entry_terms.write": "Write the terms",
  "entry_terms.change": "Change the terms",
  "entry_terms.text": "Terms",
  "entry_terms.help":
    "Oculus offers words to start from. They are not legal advice: have someone who gives you that read them first. A change is for the next signature, and earlier ones keep what they accepted.",
  "entry_terms.save": "Save the terms",
  "returns.title": "Due back",
  "returns.count":
    "{count, plural, one {# thing left with you or sent out is due back.} other {# things left with you or sent out are due back.}}",
  "returns.open.intake": "Open Intakes",
  "returns.open.exit": "Open Exits",
  "returns.state.overdue": "Due back since {when}",
  "returns.state.soon": "Due back on {when}",
  "returns.remind.lead":
    "Emails everyone who may change these. Each one again only after a week. The owner isn't emailed.",
  "returns.remind.sent":
    "{sent, plural, =0 {No one was emailed} one {# person emailed} other {# people emailed}} about {reminded, plural, =0 {nothing} one {# return} other {# returns}}; {skipped, plural, =0 {none left out} other {# left out}}.",
  // Staff notifications (T-202, D-820).
  "notifications.title": "Notifications",
  "notifications.bell":
    "Notifications, {count, plural, =0 {none unread} one {# unread} other {# unread}}",
  "notifications.none": "Nothing needs you right now.",
  "notifications.new": "Unread:",
  "notifications.urgent": "Urgent",
  "notifications.mark_all_read": "Mark all read",
  "notifications.close": "Close",
  "notifications.clear": "Clear",
  "notifications.clear_one": "Clear: {what}",
  "notifications.was_me": "That was me",
  "notifications.was_me_one": "That was me: {what}",
  "notifications.clear_group": "Clear group",
  "notifications.clear_group_named": "Clear group: {group}",
  "notifications.restore": "Bring back",
  "notifications.restore_one": "Bring back: {what}",
  "notifications.snooze": "Snooze",
  "notifications.snooze_one": "Snooze: {what}",
  "notifications.snooze_until": "Snooze until",
  "notifications.snooze.later_today": "Later today",
  "notifications.snooze.tomorrow": "Tomorrow",
  "notifications.snooze.next_week": "Next week",
  "notifications.snooze.pick": "Pick a date",
  "notifications.snooze.set": "Snooze",
  "notifications.snooze.not_a_day": "Pick a day after today, within a year.",
  "notifications.snoozed_until": "Snoozed until {when}",
  "notifications.cleared": "Cleared",
  "notifications.undo": "Undo",
  "notifications.undone": "Put back as it was.",
  "notifications.done.read": "{count, plural, one {Marked read.} other {# marked read.}}",
  "notifications.done.unread": "{count, plural, one {Marked unread.} other {# marked unread.}}",
  "notifications.done.clear": "{count, plural, one {Cleared.} other {# cleared.}}",
  "notifications.done.restore": "{count, plural, one {Brought back.} other {# brought back.}}",
  "notifications.done.snooze": "{count, plural, one {Snoozed.} other {# snoozed.}}",
  "notifications.more_in_group": "{count, plural, one {# more} other {# more}} in this group.",
  "notifications.view_all": "View all",
  "notifications.lead":
    "What needs you, and what happened to your work, on every site you use. Snoozing or clearing one changes only your own list.",
  "notifications.filter": "Filter notifications",
  "notifications.show": "Show",
  "notifications.view.now": "In the bell now",
  "notifications.view.unread": "Unread",
  "notifications.view.snoozed": "Snoozed",
  "notifications.view.cleared": "Cleared",
  "notifications.group": "Group",
  "notifications.every_group": "Every group",
  "notifications.site": "Site",
  "notifications.every_site": "Every site",
  "notifications.search": "Search",
  "notifications.select": "Select: {what}",
  "notifications.select_all": "Select all shown",
  "notifications.selected": "{count, plural, =0 {None selected} other {# selected}}",
  "notifications.mark_read": "Mark read",
  "notifications.urgent_stay":
    "Urgent ones can be snoozed, but stay until they are fixed. A sign-in alert goes once you say it was you.",
  "notifications.none_match": "No notifications match.",
  "notifications.show_more": "Show more ({count} left)",
  "notifications.home": "Back to your sites",
  "notifications.choices": "What your bell shows",
  "notifications.choices_help":
    "Turn off a group you don't want. Urgent ones always show, and this changes nothing for anyone else.",
  "notifications.choices_saved": "Saved.",
  "notifications.missing":
    "These couldn't be read just now, so some may be missing: {groups}. Try again in a few minutes.",
  "notifications.group.review": "Needs your review",
  "notifications.group.due": "Due and overdue",
  "notifications.group.work": "Your work",
  "notifications.group.system": "System",
  "notifications.group.security": "Security",
  "notifications.banner": "Urgent",
  "notifications.look": "Look at it",
  "notifications.look_at": "Look at it: {what}",
  "notifications.snooze_tomorrow": "Snooze until tomorrow",
  "notifications.snooze_tomorrow_one": "Snooze until tomorrow: {what}",
  // What each kind says: no donor, no visitor, no NAGPRA or protocol detail.
  "notifications.kind.records_to_review":
    "{count, plural, one {# record is} other {#{more, select, yes {+} other {}} records are}} waiting for review",
  "notifications.kind.changes_to_review":
    "{count, plural, one {# change of a published record is} other {#{more, select, yes {+} other {}} changes of published records are}} waiting for approval",
  "notifications.kind.public_submissions":
    "{count, plural, one {# new message} other {# new messages}} from the public site's forms",
  "notifications.kind.item_messages":
    "{count, plural, one {# new message about an item} other {# new messages about items}}{detail, select, urgent {, about something harmful or private: look soon} other {}}",
  "notifications.kind.transcriptions_to_check":
    "{count, plural, one {# page typed up by a volunteer is} other {# pages typed up by volunteers are}} waiting to be checked",
  "notifications.kind.community_records_waiting":
    "{count, plural, one {# community record is} other {# community records are}} waiting for review",
  "notifications.kind.deeds_to_check":
    "{count, plural, one {# signed deed form is} other {# signed deed forms are}} waiting to be checked",
  "notifications.kind.copy_requests":
    "{count, plural, one {# request for copies is} other {# requests for copies are}} waiting for an answer",
  "notifications.kind.published_on_date":
    '{detail, select, site_published {The site "{name}" was published on its set date} other {The exhibit "{name}" was published on its set date}}',
  "notifications.kind.not_published_on_date":
    "{detail, select, site_changed {The site \"{name}\" was changed after its date was set, so it won''t be published by itself} site_failed {The site \"{name}\" couldn''t be published on its set date} exhibit_changed {The exhibit \"{name}\" was changed after its date was set, so it won''t be published by itself} other {The exhibit \"{name}\" couldn''t be published on its set date}}",
  "notifications.kind.exhibit_items_gone":
    'Visitors no longer see {count, plural, one {# item} other {# items}} in the exhibit "{name}"',
  "records.page_uses.title": "Unpublish it? It is used on your sites",
  "records.page_uses.confirm": "Unpublish it",
  "records.page_uses.lead": "Visitors will no longer see it here:",
  "records.page_uses.page": 'The page "{name}"',
  "records.page_uses.exhibit_page": 'The page "{name}" of the exhibit "{exhibit}"',
  "records.page_uses.exhibit": 'The header or menus of the exhibit "{name}"',
  "records.page_uses.block": 'The block "{name}", used on several pages',
  "records.page_uses.draft": "{where} (not published yet)",
  "records.page_uses.on_site": "{where}, on {site}",
  "records.page_uses.unnamed":
    "{count, plural, one {# page} other {# pages}} not published yet, on a site you don't manage",
  "records.page_uses.told":
    "Those pages leave it out by themselves, and the people who edit the exhibits are told.",
  "records.page_uses.short": "Used here:",
  "site_copy.copy": "Copy",
  "site_copy.name": "Copy {name}",
  "site_copy.title": "Copy of {name}",
  "site_copy.done": 'Copied as a draft: "{name}", at {address}.',
  "site_copy.open": "Open {name} in the page builder",
  "exhibit.gone.lead":
    "Visitors no longer see {count, plural, one {# item} other {# items}} of this exhibit:",
  "exhibit.gone.item": "{title}, not public since {day}, on",
  "exhibit.gone.deleted": "{title}, deleted {day}, on",
  "exhibit.gone.unnamed": "An item",
  "exhibit.gone.header": "the exhibit's header or menus",
  "exhibit.gone.help":
    "Take each out of its page or put another in its place, then publish the exhibit. If an item is published again, it is back by itself.",
  "notifications.kind.report_replies":
    '{count, plural, one {# reply} other {# replies}} to a shared report {count, plural, one {is} other {are}} waiting{named, select, yes { on "{name}"} other {}}',
  "notifications.kind.loan_overdue": "Loan {name} is overdue: it was due back {on}",
  "notifications.kind.loan_due_soon":
    "{detail, select, in {Loan {name} goes back to its lender by {on}} other {Loan {name} is due back from its borrower by {on}}}",
  "notifications.kind.condition_checks_due":
    "{count, plural, one {# condition check is} other {# condition checks are}} {detail, select, late {due or already late} other {due soon}}",
  "notifications.kind.care_due":
    "{count, plural, one {# care task is} other {# care tasks are}} {detail, select, late {due or already late} other {due soon}}",
  "notifications.kind.storage_overdue":
    "{count, plural, one {# item hasn't} other {# items haven't}} come back to storage by the day set",
  "notifications.kind.policy_ending": "An insurance policy ends {on}",
  "notifications.kind.rights_ending":
    "{count, plural, one {# right or permission} other {# rights and permissions}} {detail, select, late {ending soon or already ended} other {ending soon}}",
  "notifications.kind.incidents_open":
    "{count, plural, one {# incident of damage or loss is} other {# incidents of damage or loss are}} still open",
  "notifications.kind.inventory_open": 'The inventory check "{name}" is still open',
  "notifications.kind.records_missing":
    "{count, plural, one {# item is} other {# items are}} missing after an inventory check",
  "notifications.kind.memberships_ending":
    "{count, plural, one {# membership ends} other {# memberships end}} in the next 30 days",
  "notifications.kind.nagpra_due":
    "{detail, select, summary {A NAGPRA summary is due {on}} summary_late {A NAGPRA summary is overdue: it was due {on}} inventory {A NAGPRA inventory is due {on}} inventory_late {A NAGPRA inventory is overdue: it was due {on}} notice {A NAGPRA notice is due {on}} notice_late {A NAGPRA notice is overdue: it was due {on}} request_late {A step on a NAGPRA request is overdue: it was due {on}} other {A step on a NAGPRA request is due {on}}}",
  "notifications.kind.exhibits_to_review": 'The exhibit "{name}" is waiting for review',
  "notifications.kind.exhibit_sent_back": 'The exhibit "{name}" was sent back to you to finish',
  "notifications.kind.record_sent_back":
    '{named, select, yes {"{name}" was} other {A record of yours was}} sent back to you to finish',
  "notifications.kind.records_published":
    '{named, select, yes {"{name}", which you sent for review, was published} other {{count, plural, one {A record you sent for review was} other {# records you sent for review were}} published}}',
  "notifications.kind.changes_approved":
    '{named, select, yes {Your change of "{name}" was approved} other {{count, plural, one {A change of yours was} other {# changes of yours were}} approved}}',
  "notifications.kind.change_turned_down":
    'Your change of {named, select, yes {"{name}"} other {a record}} {detail, select, closed {was closed, because the record changed meanwhile} other {was turned down}}',
  "notifications.kind.import_finished":
    "{detail, select, ead {Your finding aid import finished: {count, plural, one {# record} other {# records}} made} omeka {Your Omeka import finished} other {Your newspaper import finished}}",
  "notifications.kind.import_failed":
    "{detail, select, ead {Your finding aid import failed, and nothing was made} omeka {Your Omeka import didn't finish} other {Your newspaper import didn't finish}}",
  "notifications.kind.export_ready": "The bag of files you asked for is ready to download",
  "notifications.kind.export_failed": "The bag of files you asked for couldn't be made",
  "notifications.kind.text_read":
    'The text you asked to be read is ready{named, select, yes {: "{name}"} other {{count, plural, one {} other {, for # files}}}}',
  "notifications.kind.text_not_read":
    "The text of {count, plural, one {a file} other {# files}} you asked for couldn't be read",
  "notifications.kind.backup_failed":
    "{detail, select, missed {The last scheduled backup didn't run} other {The last backup failed}}. Until one works, new records have no fresh copy.",
  "notifications.kind.update_job_stopped":
    "{detail, select, never_run {The update job has never run} unreadable {The update job's status can't be read} other {The update job has stopped}}, so this site doesn't update itself.",
  "notifications.kind.files_newly_failed":
    "{count, plural, one {A stored file has} other {# stored files have}} changed, gone missing or can't be read, and nobody has looked yet{detail, select, no_email {. Email isn't set up, so nobody was emailed} other {}}",
  "notifications.kind.files_failed_check":
    "{count, plural, one {# stored file copy has} other {# stored file copies have}} failed its check",
  "notifications.kind.files_short_copies":
    "{count, plural, one {# stored file has} other {# stored files have}} {detail, select, none {no good copy left} other {only one good copy}}",
  "notifications.kind.offsite_trouble": "Files can't be copied to your off-site storage",
  "notifications.kind.formats_at_risk":
    "{count, plural, one {# stored file is} other {# stored files are}} in a format at risk of becoming unreadable",
  "notifications.kind.update_available": "Oculus {name} is available",
  "notifications.kind.update_waiting":
    "An update with database changes is waiting for you to install it",
  "notifications.kind.update_failed":
    "The update to {name} didn't finish; the site stays on its version",
  "notifications.kind.update_installed": "Oculus was updated to {name}",
  "notifications.kind.sync_trouble":
    '{detail, select, conflicts {The sync link "{name}" has {count, plural, one {# record} other {# records}} changed on both sides} other {The sync link "{name}" failed on its last run}}',
  "notifications.kind.problems_open":
    "Oculus found {count, plural, one {# problem} other {# problems}} in itself",
  "notifications.kind.setup_unfinished": "Your system setup isn't finished yet: check my setup",
  // What the server's JHOVE said of the preservation TIFFs (S-538, D-774): Settings › File formats.
  "preservation.jhove.checked":
    "JHOVE, a separate program that knows the TIFF standard, checked {count, plural, one {# TIFF} other {# TIFFs}} and found {bad, plural, =0 {nothing wrong} one {# not valid: see the Problems list} other {# not valid: see the Problems list}}.",
  // Checking a finished bag (S-593, D-773): Settings › Bags.
  "preservation.bag_check.ask": "Check this bag",
  "preservation.bag_check.ask_for": "Check this bag: {what}",
  "preservation.bag_check.asked": "The background job checks the bag within a few minutes.",
  "preservation.bag_check.waiting": "Being checked: {percent, number}% done.",
  "preservation.bag_check.passed":
    "Checked {when, date, medium}: every file is there and unchanged, and its METS and PREMIS files follow their standards.",
  "preservation.bag_check.problems":
    "Checked {when, date, medium}: {count, plural, one {# problem} other {# problems}} found. Make a new bag, and don't rely on this one.",
  "preservation.bag_check.failed":
    "{failure, select, bag_gone {The bag's file isn't there any more, so it couldn't be checked.} broken_archive {The bag's file is cut short or damaged. Make a new bag.} not_a_bag {The file isn't a bag. Make a new one.} too_many_files {The bag holds more files than can be checked here.} other {The check couldn't be finished. Ask for it again.}}",
  "preservation.bag_check.more": "And {count, number} more.",
  "preservation.bag_check.too_large":
    "{count, plural, one {# METS or PREMIS file is} other {# METS or PREMIS files are}} too large to check against the standard.",
  "preservation.bag_check.problem.unreadable": "This file couldn't be read",
  "preservation.bag_check.problem.unsafe_path": "A path a bag may not hold",
  "preservation.bag_check.problem.listed_twice": "The bag holds this file twice",
  "preservation.bag_check.problem.bad_bagit_txt": "The bag doesn't say it is a BagIt 1.0 bag",
  "preservation.bag_check.problem.no_manifest": "The bag has no list of its files",
  "preservation.bag_check.problem.bad_manifest": "A line in the list of files can't be read",
  "preservation.bag_check.problem.missing_file": "This file is on the list but not in the bag",
  "preservation.bag_check.problem.not_in_manifest": "This file is in the bag but not on the list",
  "preservation.bag_check.problem.manifest_not_in_tag_manifest":
    "The list of files isn't itself on the bag's list of lists",
  "preservation.bag_check.problem.wrong_checksum": "This file changed since the bag was made",
  "preservation.bag_check.problem.wrong_total":
    "The bag's own total of files and bytes isn't what it holds",
  "preservation.bag_check.problem.fetch_not_supported":
    "Part of the bag is only named by web address",
  "preservation.bag_check.problem.bad_xml": "This file doesn't follow its standard",
  "preservation.bag_check.problem.mets_wrong_file":
    "The METS file names a file that isn't there, or is another",
  // Which copies are made from each format (S-592, D-772): Settings › File formats, and a file's history.
  "preservation.rules.col": "Copies made",
  "preservation.rules.none": "None",
  "preservation.rules.tiff": "TIFF to keep",
  "preservation.rules.pdfa": "PDF/A to keep",
  "preservation.rules.jpeg": "JPEG to look at",
  "preservation.rules.webp": "WebP to look at",
  "preservation.rules.choose": "Copies",
  "preservation.rules.choose_of": "Choose copies of {name}",
  "preservation.rules.form": "Copies made from {name}",
  "preservation.rules.master": "Copy to keep (preservation copy)",
  "preservation.rules.access": "Smaller copy to look at (access copy)",
  "preservation.rules.back": "Go back to what Oculus does by itself",
  "preservation.rules.saved":
    "The copies made from {name} are changed. The background job makes them a few at a time; the originals stay as they are.",
  "preservation.rules.no_tool":
    "This needs {tool} on the server, and it isn't set up. Files wait until it is.",
  "preservation.rules.made":
    "{none, select, yes {} other {Also made: {documents, plural, one {# PDF/A copy} other {# PDF/A copies}} and {access, plural, one {# access copy} other {# access copies}} ({size}). }}{tool, plural, =0 {} one {# waits for a program the server doesn't have. } other {# wait for a program the server doesn't have. }}{failed, plural, =0 {} one {# failed in its program and is tried again later.} other {# failed in their program and are tried again later.}}",
  "preservation.rules.document_copy":
    "Preservation copy: a PDF/A, {size}, made {when, date, medium}.",
  "preservation.rules.access_copy":
    "Access copy: {width, number} × {height, number} pixels, {size}, made {when, date, medium}.",
  "preservation.rules.download": "Download it",
  // A file's technical details (S-591, D-771): its history panel, and Settings › File formats.
  "preservation.formats.technical":
    "Technical details (size, colour, pages, length and what is written inside a file): {read, plural, one {# file} other {# files}} read, {waiting, number} waiting, {incomplete, number} with a part Oculus couldn't read.",
  "technical.heading": "Technical details",
  "technical.waiting": "Not read yet: the background job reads new files within a few minutes.",
  "technical.none": "This kind of file has no technical details to read.",
  "technical.read_by": "Read {when, date, medium} by {readers}.",
  "technical.written": "Written inside the file ({count, number})",
  "technical.pixels": "{width, number} × {height, number} pixels",
  "technical.ppi": "{n, number} pixels an inch",
  "technical.hertz": "{n, number} Hz",
  "technical.size": "Size",
  "technical.color": "Colour",
  "technical.profile": "Colour profile",
  "technical.depth": "Bits a colour",
  "technical.compression": "Compression",
  "technical.resolution": "Resolution",
  "technical.images": "Images in the file",
  "technical.pages": "Pages",
  "technical.version": "PDF version",
  "technical.title": "Title in the file",
  "technical.author": "Author in the file",
  "technical.made_with": "Made with",
  "technical.encrypted": "Protected (encrypted)",
  "technical.length": "Length",
  "technical.container": "Container",
  "technical.frame": "Frame size",
  "technical.frame_rate": "Frames a second",
  "technical.video": "Picture coding",
  "technical.audio": "Sound coding",
  "technical.sample_rate": "Sample rate",
  "technical.channels": "Channels",
  "technical.sound_depth": "Bits a sample",
  "technical.unread.damaged": "Part of it couldn't be read: the file is cut short or damaged.",
  "technical.unread.too_large": "Part of it is too large to read here.",
  "technical.unread.unsupported": "Oculus can't read this format's details yet.",
  "technical.unread.tool_failed": "A program set up to read it failed on this file.",
  // The at-risk report and the format-risk registry (S-590, D-770): Settings › File formats.
  "preservation.risk_files.which": "Which files",
  "preservation.risk_files.record": "Record",
  "preservation.risk_files.record_id": "Record ID",
  "preservation.risk_files.bytes": "Size in bytes",
  "preservation.risk_files.none": "No stored file is in an at-risk format.",
  "preservation.risk_files.none_unidentified": "Every file looked at so far was identified.",
  "preservation.risk_files.caption": "Files in at-risk formats, with their records",
  "preservation.risk_files.caption_unidentified": "Files not identified, with their records",
  "preservation.risk_files.more": "Show more files",
  "preservation.risk_files.csv": "Save the whole list (CSV)",
  "preservation.registry.title": "What each format counts as",
  "preservation.registry.lead":
    "Oculus starts with its own list, guided by the Library of Congress's recommended formats. It is a help for planning, not a verdict on any file. Change a format's class when your archive sees it differently. Images in at-risk formats get a preservation copy where Oculus can make one.",
  "preservation.registry.show": "Formats shown",
  "preservation.registry.show_held": "Formats your files have",
  "preservation.registry.show_all": "Every format on the list",
  "preservation.registry.none_held": "No stored file has been identified yet.",
  "preservation.registry.caption": "Formats and what they count as",
  "preservation.registry.class": "Counts as",
  "preservation.registry.why": "Why",
  "preservation.registry.change_col": "Change",
  "preservation.registry.change": "Change",
  "preservation.registry.change_of": "Change {name}",
  "preservation.registry.form": "What {name} counts as",
  "preservation.registry.back": "Go back to Oculus's: {risk}",
  "preservation.registry.by": "({name}, {when, date, medium}; Oculus's own: {risk})",
  "preservation.registry.someone": "someone no longer here",
  "preservation.registry.marked": "{name} is changed.",
  "preservation.registry.unmarked": "{name} counts as Oculus's list says again.",
  "preservation.registry.reason.open_standard":
    "Open, documented and widely read: a format archives choose to keep.",
  "preservation.registry.reason.lossless_sound":
    "Sound kept whole, in a documented and widely read format.",
  "preservation.registry.reason.plain_text": "Plain text, readable without special software.",
  "preservation.registry.reason.pdf_a":
    "PDF/A: made for long keeping, with everything it needs inside.",
  "preservation.registry.reason.loses_detail":
    "Common and documented, but it leaves out some detail to save space.",
  "preservation.registry.reason.documented": "Common and documented; watch it over the years.",
  "preservation.registry.reason.pdf":
    "Common and documented, but a PDF that isn't PDF/A may need fonts or files it doesn't hold.",
  "preservation.registry.reason.office":
    "Common and documented, but how it looks depends on the program that opens it.",
  "preservation.registry.reason.codecs":
    "A common container; what can play it depends on how the sound or picture inside is coded.",
  "preservation.registry.reason.web":
    "Documented, but how it looks depends on the browser and on files outside it.",
  "preservation.registry.reason.one_company":
    "One company's format, which few other programs read fully.",
  "preservation.registry.reason.old": "An older format that fewer programs open as time passes.",
  "preservation.registry.reason.few_readers": "Few programs read it.",
  "preservation.registry.reason.package":
    "A package of other files, whose own formats aren't known until it is opened.",
  "preservation.registry.reason.same_kind": "Classed as other files of its kind are.",
  "preservation.registry.reason.not_listed":
    "Not on Oculus's list, so at risk until someone looks at it.",
  "admin.root.api.something_went_wrong_try_again": "Something went wrong. Try again.",
  "admin.root.api.oculus_couldn_t_be_reached_check":
    "Oculus couldn't be reached. Check the connection and try again.",
  "admin.root.api.too_many_tries_from_here_in":
    "Too many tries from here in a short time. Wait a minute and try again.",
  "admin.root.api.too_many_tries_wait_seconds_and": "Too many tries. Wait {seconds} and try again.",
  "admin.root.api.too_many_tries_wait_a_little": "Too many tries. Wait a little and try again.",
  "admin.root.api.oculus_is_busy_just_now_try": "Oculus is busy just now. Try again in a moment.",
  "admin.root.api.your_sign_in_has_ended_sign": "Your sign-in has ended. Sign in again.",
  "admin.root.api.for_safety_this_needs_a_fresh":
    "For safety, this needs a fresh sign-in. Sign out, sign in again, then try again straight away.",
  "admin.root.api.enter_your_password_again_in_the":
    "Enter your password again in the box above, then choose Save again.",
  "admin.root.api.this_page_is_out_of_date": "This page is out of date. Reload it and try again.",
  "admin.root.api.seconds_seconds": "{seconds} seconds",
  "admin.root.api.about_n_minutes":
    "{minutes, plural, one {about a minute} other {about # minutes}}",
  "admin.nagpra.nagpra_requests.43_cfr_rule": "43 CFR {rule}",
  "admin.records.translated_field.title_in": "The title in {language}.",
  "admin.records.translated_field.field_in": "{field}, in {language}.",
  "admin.settings.translated_field.this_field_translates": "This field translates",
  "admin.settings.translated_field.nothing": "Nothing: it has a text of its own",
  "admin.settings.translated_field.the_title": "The title",
  "admin.settings.translated_field.what_it_is_for":
    "Choose the title or another text field to keep the same text here in another language.",
  "admin.settings.translated_field.follows_its_original":
    "Someone types the translation; nothing is translated by a machine. Visitors see it when they read the site in this language. Who sees it, and the rules for when it shows, are its original's.",
  "admin.settings.translated_field.language": "Language",
  "admin.settings.translations.tab": "Languages",
  "admin.settings.translations.title": "The words of Oculus in other languages",
  "admin.settings.translations.lead":
    "Someone who knows a language can put Oculus's own words into it, or correct them. Download the file, have them fill it in, then check it here and accept each text you agree with. Nothing changes in Oculus until an update brings the accepted texts.",
  "admin.settings.translations.words_not_fetched":
    "The words couldn't be read just now. Check your connection and try again.",
  "admin.settings.translations.get_a_file": "Get a file to fill in",
  "admin.settings.translations.language": "Language",
  "admin.settings.translations.counting": "Counting what is done…",
  "admin.settings.translations.done_so_far":
    "{language}: {done, number} of {all, number} texts so far.",
  "admin.settings.translations.how_to_fill_it_in":
    "The file is plain text. For each entry, the translator reads “english” and writes the translation in “text”. Words inside curly brackets, such as '{'name'}', stay as they are.",
  "admin.settings.translations.download": "Download the {language} file",
  "admin.settings.translations.check_a_file": "Check a file that came back",
  "admin.settings.translations.check_lead":
    "The file is read only in this browser. It isn't sent anywhere or kept.",
  "admin.settings.translations.file": "Translations file (.json)",
  "admin.settings.translations.working": "Working…",
  "admin.settings.translations.too_large": "The file is too large.",
  "admin.settings.translations.result_of": "What {name} holds",
  "admin.settings.translations.not_read": "This file can't be used.",
  "admin.settings.translations.summary":
    "{language}: {changes, plural, =0 {no new or changed texts} one {# new or changed text} other {# new or changed texts}}, {refused, number} refused, {untranslated, number} left empty.",
  "admin.settings.translations.refused_texts":
    "{count, plural, one {Why # text was refused} other {Why # texts were refused}}",
  "admin.settings.translations.and_more": "And {count, number} more.",
  "admin.settings.translations.read_each":
    "Read each text beside the English and tick the ones you accept.",
  "admin.settings.translations.page_of": "Page {page, number} of {pages, number}",
  "admin.settings.translations.accept_this_page": "Accept all on this page",
  "admin.settings.translations.english": "English",
  "admin.settings.translations.now": "Now",
  "admin.settings.translations.proposed": "Proposed",
  "admin.settings.translations.accept_one": "Accept: {text}",
  "admin.settings.translations.none_yet": "(none yet)",
  "admin.settings.translations.previous": "Previous",
  "admin.settings.translations.next": "Next",
  "admin.settings.translations.not_kept":
    "Your ticks are kept only while this page is open. Download the accepted texts before you leave; to carry on later, check the same file again.",
  "admin.settings.translations.download_accepted":
    "{count, plural, =0 {Download the accepted texts} one {Download # accepted text} other {Download # accepted texts}}",
  // Records copied from Omeka by hand before the import (S-1005).
  "omeka_copies.title": "May be here already",
  "omeka_copies.lead":
    "The staff notes of these records say they came from an Omeka item. Say whether each one is that item. A yes leaves the record exactly as it is and adds only the files it doesn't have. A no imports the item as a new record.",
  "omeka_copies.left":
    "{count, plural, one {# match still needs an answer} other {# matches still need an answer}} before the import can start.",
  "omeka_copies.none_left":
    "All answered. {count, plural, =0 {None are the same.} one {# record is here already and will be left as it is.} other {# records are here already and will be left as they are.}}",
  "omeka_copies.yes_alike":
    "{count, plural, one {Say yes to the # match with the same title} other {Say yes to the # matches with the same title}}",
  "omeka_copies.yes_all":
    "{count, plural, one {Say yes to the # item with only one likely record} other {Say yes to all # items with only one likely record}}",
  "omeka_copies.in_omeka": "In Omeka",
  "omeka_copies.here": "Here already",
  "omeka_copies.files": "Files",
  "omeka_copies.same": "The same item?",
  "omeka_copies.set": "{text} (Omeka item set {id})",
  "omeka_copies.file_counts": "{here, number} here, {added, number} to add",
  "omeka_copies.ask": "Is {title} Omeka item {id}?",
  "omeka_copies.yes": "Yes",
  "omeka_copies.no": "No",
  "omeka_copies.more": "Show {count, number} more",
  "omeka_copies.unanswered":
    "Some Omeka items may be here already, copied by hand. Do the dry run and say which are the same first.",
  "omeka_copies.in_report":
    "{count, plural, one {# record may be an Omeka item copied by hand before.} other {# records may be Omeka items copied by hand before.}} The import waits until each has an answer on the screen.",
  "omeka_copies.result":
    "{count, plural, one {# record or file was here already and was left as it is.} other {# records and files were here already and were left as they are.}}",
  // The Omeka S dry run's report, and why a read stopped (T-100).
  "omeka_report.section.first": "Put right first",
  "omeka_report.section.unmapped": "What didn't map",
  "omeka_report.section.rights": "Rights",
  "omeka_report.section.drafts": "What stays a draft",
  "omeka_report.section.files": "Files",
  "omeka_report.section.also": "Also worth knowing",
  "omeka_report.all_mapped": "Everything has a place in Oculus.",
  "omeka_report.template_kinds":
    "The template {template} can't hold everything an import makes. It must also be for: {kinds}. Change the template, or name another one in the mapping.",
  "omeka_report.kind.archival_unit": "collections",
  "omeka_report.kind.object": "items",
  "omeka_report.kind.digital_asset": "files",
  "omeka_report.missing_required":
    "{count, plural, one {# record has} other {# records have}} nothing for {field}, which the template requires, so {count, plural, one {it} other {they}} can't be made. Map a property to that field, or make it optional in the template.",
  "omeka_report.short":
    "Omeka said it has {total, number} {what}, but {read, number} were read. Read the site again.",
  "omeka_report.resource.items": "items",
  "omeka_report.resource.item_sets": "item sets",
  "omeka_report.resource.media": "media",
  "omeka_report.unmapped":
    "{label} ({term}) has no place in Oculus. {count, plural, one {Its # value goes} other {Its # values go}} to the staff notes. To show it, give it a field in the mapping.",
  "omeka_report.noted":
    "{label}: {count, plural, one {# value goes} other {# values go}} to the staff notes. {why}",
  "omeka_report.note.does_not_fit":
    "The field can't take what was written: a date Oculus can't read for certain, say, or more words than it holds.",
  "omeka_report.note.extra_value": "The field takes one value, and the first was used.",
  "omeka_report.note.extra_title": "A record has one title, and the first was used.",
  "omeka_report.note.no_field": "The mapping names no field for this kind of value.",
  "omeka_report.note.unreadable": "A kind of value Oculus doesn't know, kept as Omeka wrote it.",
  "omeka_report.note.annotation":
    "Notes Omeka keeps on a single value; the value itself came over.",
  "omeka_report.note.private_value": "Private in Omeka: only staff will see this.",
  "omeka_report.note.private_link":
    "Names an item that is private in Omeka, so its name isn't shown.",
  "omeka_report.note.unmapped": "The mapping gives them no place.",
  "omeka_report.example": "{text} (Omeka {id})",
  "omeka_report.counted": "{text}: {count, number}",
  "omeka_report.unreadable_values":
    "{count, plural, one {# value couldn't be read at all and doesn't} other {# values couldn't be read at all and don't}} come over: empty, or past what one record can hold.",
  "omeka_report.unreadable_resources":
    "{count, number} {what} couldn't be read and won't come over.",
  "omeka_report.links_as_text":
    "{count, plural, one {# link to another item is} other {# links to other items are}} kept as that item's name, because the field can't link to it.",
  "omeka_report.classes":
    "{count, plural, one {# record has} other {# records have}} an Omeka class. Oculus has no classes, so its name is kept in the staff notes.",
  "omeka_report.own_thumbnails":
    "{count, plural, one {# item or item set has} other {# items or item sets have}} a thumbnail picture of its own in Omeka. It doesn't come over; Oculus shows a picture from its files.",
  "omeka_report.languages":
    "{count, plural, one {# value is} other {# values are}} marked with a language in Omeka. The words come over; the language mark doesn't.",
  "omeka_report.notes_cut":
    "{count, plural, one {# record has} other {# records have}} more staff notes than one field can hold; the end was cut.",
  "omeka_report.unsupported_rights":
    "{count, plural, one {# rights address isn't one} other {# rights addresses aren't ones}} Oculus takes as a statement, such as an older Creative Commons license. It is kept as a rights note.",
  "omeka_report.private_title":
    "{count, plural, one {# record is} other {# records are}} public in Omeka with a private title. The title goes to the staff notes and the record stays a draft: give it a title the public may see.",
  "omeka_report.private":
    "Private in Omeka, and private drafts here: {items, plural, one {# item} other {# items}}, {sets, plural, one {# item set} other {# item sets}} and {media, number} media.",
  "omeka_report.none_private":
    "Nothing read is private in Omeka. If the site has private items, the key couldn't see them: read it again with a key of a user who can.",
  "omeka_report.media": "media {id}",
  "omeka_report.lost_file": "{name}, of item {item}: {why}",
  "omeka_report.lost.file_missing": "Omeka no longer has it",
  "omeka_report.lost.checksum_mismatch": "it isn't the file Omeka recorded, so it may be damaged",
  "omeka_report.lost.file_too_large": "it is too large to download",
  "omeka_report.lost.file_not_public": "its address isn't a public one",
  "omeka_report.lost.file_unreachable": "it couldn't be downloaded",
  "omeka_report.lost.unknown": "it has no file or address",
  "omeka_report.too_large_files":
    "{count, plural, one {# file is} other {# files are}} larger than this server takes. The record is made without its file.",
  "omeka_report.reordered_files":
    "{count, plural, one {# item has files that will} other {# items have files that will}} show in another order: Oculus's public pages list an item's files by title, not in Omeka's order.",
  "omeka_report.orphan_media":
    "{count, plural, one {# file belongs} other {# files belong}} to an item that wasn't read, and won't come over.",
  "omeka_report.dates_read":
    "{count, plural, one {# date in words was} other {# dates in words were}} read as a date. The words are kept in the staff notes.",
  "omeka_report.date_read": "{text} becomes {read} (Omeka {id})",
  "omeka_report.extra_item_sets":
    "{count, plural, one {# item is} other {# items are}} in more than one item set. Each is filed in its first; the others aren't kept.",
  "omeka_report.unknown_item_sets":
    "{count, plural, one {# item is} other {# items are}} in an item set that wasn't read, perhaps a private one.",
  "omeka_report.untitled":
    "{count, plural, one {# record has no title and will be called “Untitled” with its Omeka number.} other {# records have no title and will be called “Untitled” with their Omeka numbers.}}",
  "omeka_report.more": "and {count, number} more",
  "omeka_report.more_in_file": "and {count, number} more, in the downloaded report",
  "omeka_report.private_note":
    "Private values, and what private items say, are counted here and never quoted.",
  "omeka_report.download": "Download this report",
  "omeka_report.file_title": "Omeka S import: what the dry run found",
  "omeka_report.made": "Dry run done {when}",
  "omeka_report.fresh": "Start over instead of carrying on",
  "omeka_report.read.not_allowed":
    "Omeka refused the API key. Check both halves of it, and that its user can still sign in.",
  "omeka_report.read.key_incomplete":
    "The API key isn't whole: it needs both its identity and its credential, with no spaces.",
  "omeka_report.read.not_omeka":
    "There is no Omeka S API at that address. Give the address of the whole Omeka S installation, not of one of its pages.",
  "omeka_report.read.not_public":
    "That address is on a private network. Tick the box for a test install if that is right.",
  "omeka_report.read.redirected_away":
    "That address leads to another site, so the key wasn't sent on. Give the address it leads to.",
  "omeka_report.read.unreachable":
    "The Omeka site didn't answer. Try again later, and it carries on where it was.",
  "omeka_report.read.other_source":
    "What was read before is from another Omeka site. Tick “Start over instead of carrying on” to read this one in its place.",
  "omeka_report.read.unreadable_snapshot": "What was read before is damaged. Start over.",
});
