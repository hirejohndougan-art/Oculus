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
  "admin.accessions.accession_list.show_more_accessions": "Show more accessions",
  "admin.accessions.accession_list.accessions": "Accessions",
  "admin.accessions.accession_list.log_new_arrivals_here_first":
    "Log new arrivals here first: a box of donated materials is one accession, before you catalog the individual items inside. It keeps the chain of custody from donor to shelf.",
  "admin.accessions.accession_list.print_accession_register": "Print accession register",
  "admin.accessions.accession_list.log_an_accession": "Log an accession",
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
  "admin.accessions.catalog_picker.search": "Search",
  "admin.accessions.deeds.deeds_of_gift": "Deeds of gift",
  "admin.accessions.deeds.the_legal_record_that_a":
    "The legal record that a donor gave the materials. Attach the signed copy to the accession when it comes back.",
  "admin.accessions.deeds.log_an_accession": "Log an accession",
  "admin.accessions.deeds.loading": "Loading…",
  "admin.accessions.deeds.1_accession_is_missing_a": "1 accession is missing a signed deed.",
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
  "admin.accessions.donor_links.1_link": "1 link",
  "admin.accessions.donor_links.made": "Made",
  "admin.accessions.donor_links.form": "Form",
  "admin.accessions.donor_links.note": "Note",
  "admin.accessions.donor_links.expires": "Expires",
  "admin.accessions.donor_links.state": "State",
  "admin.accessions.donor_links.action": "Action",
  "admin.accessions.donor_links.withdraw": "Withdraw",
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
  "admin.accessions.generate_deed.1_character": "1 character",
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
  "admin.accessions.giving.at_once": "at once",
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
  "admin.accessions.held_back.1_published_record_is_held": "1 published record is held back now",
  "admin.accessions.held_back.this_record": "this record",
  "admin.accessions.held_back.these_records": "these records",
  "admin.accessions.held_back.it": "it",
  "admin.accessions.held_back.them": "them",
  "admin.accessions.held_back.it_is": "it is",
  "admin.accessions.held_back.they_are": "they are",
  "admin.accessions.held_back.records_held_back": "Records held back",
  "admin.accessions.held_back.withdrawing": "Withdrawing…",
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
  "admin.accessions.printouts.1_accession": "1 accession",
  "admin.accessions.printouts.no_accessions_received_in_these":
    "No accessions received in these days.",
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
  "admin.accessions.signed_forms.1_signed_form_is_waiting": "1 signed form is waiting for review.",
  "admin.accessions.signed_forms.the_signed_pdf_is_now":
    "The signed PDF is now kept with the accession.",
  "admin.accessions.signed_forms.the_signed_pdf_was_already":
    "The signed PDF was already kept with the accession.",
  "admin.accessions.signed_forms.open_the_accession": "Open the accession",
  "admin.accessions.signed_forms.review": "Review",
  "admin.accessions.signed_forms.check_the_answers_and_the":
    "Check the answers and the signature, then choose the accession these materials came in with. A review is final.",
  "admin.accessions.signed_forms.accession": "Accession",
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
  "admin.authorities.authorities.nothing": "Nothing",
  "admin.authorities.authorities.authorities": "Authorities",
  "admin.authorities.authorities.add_a_person_guided": "Add a person, guided",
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
  "admin.authorities.authorities.1_record": "1 record",
  "admin.authorities.authorities.pages": "Pages",
  "admin.authorities.authorities.previous_page": "Previous page",
  "admin.authorities.authorities.next_page": "Next page",
  "admin.authorities.authority_screen.back_to_authorities": "Back to authorities",
  "admin.authorities.authority_screen.loading": "Loading…",
  "admin.authorities.authority_screen.authority_not_found": "Authority not found",
  "admin.authorities.authority_screen.there_is_no_such_authority":
    "There is no such authority on this site, or it couldn't be loaded.",
  "admin.authorities.authority_screen.1_record": "1 record",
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
  "admin.authorities.data_cleaning.once": "once",
  "admin.authorities.data_cleaning.1_record": "1 record",
  "admin.authorities.data_cleaning.record": "Record",
  "admin.authorities.data_cleaning.field": "Field",
  "admin.authorities.data_cleaning.label_on_the_link": "Label on the link",
  "admin.authorities.data_cleaning.name_of_the_record_it": "Name of the record it links to",
  "admin.authorities.data_cleaning.pages": "Pages",
  "admin.authorities.data_cleaning.previous_page": "Previous page",
  "admin.authorities.data_cleaning.next_page": "Next page",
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
  "admin.authorities.link_names.1_record": "1 record",
  "admin.authorities.link_names.link_them_to": "Link them to",
  "admin.authorities.link_names.the_record_s_id": "The record's ID",
  "admin.authorities.link_names.open_the_authority_and_copy":
    "Open the authority and copy the ID from its address.",
  "admin.authorities.link_names.linking": "Linking…",
  "admin.authorities.link_names.1_record_with_a_name":
    "1 record with a name to link is left out: a change of it is waiting for review.",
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
  "admin.authorities.merge_panel.merged": "Merged",
  "admin.authorities.merge_panel.1_record_s_link_moved": ": 1 record's link moved.",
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
  "admin.components.organization_picker.which_organization_do_you_want":
    "Which organization do you want to work in?",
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
  "admin.deaccessions.deaccessions.1_record": "1 record",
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
  "admin.exhibitions.exhibitions.exhibitions": "Exhibitions",
  "admin.exhibitions.exhibitions.1_object": "1 object",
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
  "admin.frame.frame.oculus": "Oculus",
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
  "admin.frame.site_lock.enter_the_site_s_password":
    "Enter the site's password to work in it. Your system manager can tell you what it is. You stay unlocked until you sign out or the password changes.",
  "admin.frame.site_lock.the_password_was_set_or":
    "The password was set or changed while you were working here. What you had open is kept, with anything you typed, and comes back when you enter the password.",
  "admin.frame.site_lock.site_password": "Site password",
  "admin.frame.site_lock.open_site": "Open site",
  "admin.frame.site_selector.choose_a_site": "Choose a site",
  "admin.frame.site_selector.site": "Site",
  "admin.frame.update_notice.go_to_updates": "Go to Updates",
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
  "admin.frame.view_public_site.ask_a_system_manager_to":
    "Ask a system manager to give it one under System settings › Sites.",
  "admin.frame.view_public_site.system_settings_sites": "System settings › Sites",
  "admin.frame.view_public_site.view_public_site": "View public site",
  "admin.icons.icon_picker.no_icon_chosen_the_name": "No icon chosen: the name decides.",
  "admin.icons.icon_picker.use_the_default": "Use the default",
  "admin.icons.icon_picker.search_icons": "Search icons",
  "admin.icons.icon_picker.category": "Category",
  "admin.icons.icon_picker.no_icon_matches": "No icon matches.",
  "admin.icons.icon_picker.icons": "Icons",
  "admin.idle.idle_guard.are_you_still_there": "Are you still there?",
  "admin.idle.idle_guard.you_have_changes_that_aren":
    "You have changes that aren't saved. They will be lost when you are signed out.",
  "admin.idle.idle_guard.stay_signed_in": "Stay signed in",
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
  "admin.loans.loan_screen.loading": "Loading…",
  "admin.loans.loan_screen.loan": "Loan",
  "admin.loans.loan_screen.there_is_no_such_loan":
    "There is no such loan, or it is one you can't see.",
  "admin.loans.loan_screen.back_to_the_loan_book": "Back to the loan book",
  "admin.loans.loan_screen.items": "Items",
  "admin.loans.loan_screen.items_on_this_loan_and": "Items on this loan and how each stands",
  "admin.loans.loan_screen.record": "Record",
  "admin.loans.loan_screen.where_it_stands": "Where it stands",
  "admin.loans.loan_screen.moves": "Moves",
  "admin.loans.loan_screen.action": "Action",
  "admin.loans.loan_screen.it_moved_again_after_its":
    "It moved again after its end move was linked, in a move no loan explains.",
  "admin.loans.loan_screen.its_due_date_in_the":
    "Its due date in the move log differs from the loan's end date.",
  "admin.loans.loan_screen.none_yet": "None yet",
  "admin.loans.loan_screen.cancel": "Cancel",
  "admin.loans.loan_screen.history": "History",
  "admin.loans.loan_screen.show_history": "Show history",
  "admin.loans.loan_screen.saved_versions_oldest_first": "Saved versions, oldest first",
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
  "admin.people.invite.1_day": "1 day",
  "admin.people.invite.send_the_invitation": "Send the invitation",
  "admin.people.invite.back_to_people": "Back to people",
  "admin.people.people_list.people": "People",
  "admin.people.people_list.only_system_managers_and_site":
    "Only system managers and site managers can see people.",
  "admin.people.people_list.loading": "Loading…",
  "admin.people.people_list.everyone_in_this_organization": "Everyone in this organization.",
  "admin.people.people_list.people_who_work_on_the":
    "People who work on the sites you manage, and people with no role yet.",
  "admin.people.people_list.invite_someone": "Invite someone",
  "admin.people.people_list.only_the_first_2_000": "Only the first 2,000 people are listed.",
  "admin.people.people_list.1_person": "1 person",
  "admin.people.people_list.name": "Name",
  "admin.people.people_list.email": "Email",
  "admin.people.people_list.roles": "Roles",
  "admin.people.people_list.last_signed_in": "Last signed in",
  "admin.people.people_list.disabled": "Disabled",
  "admin.people.people_list.system_manager": "System manager",
  "admin.people.people_list.not_shown": "Not shown",
  "admin.people.people_list.no_role": "No role",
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
  "admin.people.person.time": "time",
  "admin.people.person.times": "times",
  "admin.people.person.recent_wrong_code_alerts": "Recent wrong-code alerts",
  "admin.people.person.code": "code",
  "admin.people.person.codes": "codes",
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
  "admin.people.reauth.confirm_it_s_you": "Confirm it's you",
  "admin.people.reauth.for_changes_to_people": "For changes to people",
  "admin.people.reauth.and_a_code": " and a code",
  "admin.people.reauth.your_password": "Your password",
  "admin.people.reauth.code_from_your_app_or": "Code from your app, or a recovery code",
  "admin.people.reauth.confirm_and_continue": "Confirm and continue",
  "admin.people.reauth.cancel": "Cancel",
  "admin.people.reauth.email_me_a_code": "Email me a code",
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
  "admin.records.authority_lookup.look_up_in": "Look up in",
  "admin.records.authority_lookup.words_to_look_up": "Words to look up",
  "admin.records.authority_lookup.looking_up": "Looking up…",
  "admin.records.authority_lookup.look_up": "Look up",
  "admin.records.authority_lookup.close": "Close",
  "admin.records.authority_lookup.only_the_words_above_are":
    "Only the words above are sent, nothing else about the record.",
  "admin.records.authority_lookup.nothing_found": "Nothing found.",
  "admin.records.authority_lookup.look_up_results": "Look-up results",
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
  "admin.records.ead_panel.finding_aid_ead": "Finding aid (EAD)",
  "admin.records.ead_panel.download_this_unit_and_everything":
    "Download this unit and everything below it as an EAD finding aid. Staff-only fields are included and marked as staff-only, so don't publish this file as it is.",
  "admin.records.ead_panel.download_ead_2002_for_taro": "Download EAD 2002 (for TARO)",
  "admin.records.ead_panel.download_ead3": "Download EAD3",
  "admin.records.ead_panel.download_a_printable_pdf": "Download a printable PDF",
  "admin.records.ead_panel.download_marcxml": "Download MARCXML",
  "admin.records.ead_panel.download_marc_mrc": "Download MARC (.mrc)",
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
  "admin.records.field_input.staff_only": "Staff only",
  "admin.records.field_input.rights_statement_or_license": "Rights statement or license",
  "admin.records.field_input.open_the_linked_record": "Open the linked record",
  "admin.records.field_input.a_unit_above": "a unit above",
  "admin.records.field_input.relationship": "Relationship",
  "admin.records.field_input.how_this_record_relates_to":
    "How this record relates to the one it links to.",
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
  "admin.records.files_panel.none": "None",
  "admin.records.files_panel.waiting_for_approval": "Waiting for approval",
  "admin.records.files_panel.removal_waiting_for_approval": "Removal waiting for approval",
  "admin.records.files_panel.too_large_to_preview_on": "Too large to preview on this host",
  "admin.records.files_panel.files_marked_not_yet_scanned":
    "Files marked Not yet scanned were added before virus scanning was turned on. They can still be opened while they wait for their first scan. If the same file is uploaded again, every copy of it waits for that scan before it can be opened.",
  "admin.records.files_panel.files_marked_too_large_to":
    "Files marked Too large to scan are larger than the virus scanner accepts, so they have not been scanned for viruses. They were added before scanning was turned on or before its limit was lowered, and can still be opened: open them only if you trust where they came from.",
  "admin.records.files_panel.a_virus_was_found_in":
    "A virus was found in one file. It is quarantined: no one can download or open it.",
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
  "admin.records.file_viewer.previous_image": "Previous image",
  "admin.records.file_viewer.next_image": "Next image",
  "admin.records.file_viewer.close_preview": "Close preview",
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
  "admin.records.record_editor.add_many_records_below_this": "Add many records below this one",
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
  "admin.records.rights_guide.what_do_these_mean": "What do these mean?",
  "admin.reports.reports.reports": "Reports",
  "admin.reports.reports.saved_reports": "Saved reports",
  "admin.reports.reports.loading": "Loading…",
  "admin.reports.reports.none_yet_build_one_below": "None yet. Build one below and save it.",
  "admin.reports.reports.yours": " · yours",
  "admin.reports.reports.yours_shared": " · yours, shared",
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
  "admin.reports.reports.1_record": "1 record",
  "admin.reports.reports.not_every_record_is_shown":
    "Not every record is shown: the report reads at most 10,000 records and shows at most 5,000 rows. Narrow it with a filter.",
  "admin.reports.reports.counts": "Counts",
  "admin.reports.reports.empty": "(empty)",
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
  "admin.screens.move_to_authenticator.there_is_nothing_to_change":
    "There is nothing to change here: your two-step sign-in already uses an authenticator app, or your organization uses emailed codes only. To change it, ask a system manager to reset it.",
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
  "admin.settings.api_keys.api_keys": "API keys",
  "admin.settings.api_keys.loading_keys": "Loading keys…",
  "admin.settings.api_keys.no_keys_yet": "No keys yet.",
  "admin.settings.api_keys.api_keys_newest_first": "API keys, newest first",
  "admin.settings.api_keys.for": "For",
  "admin.settings.api_keys.ends_in": "Ends in",
  "admin.settings.api_keys.limits": "Limits",
  "admin.settings.api_keys.made": "Made",
  "admin.settings.api_keys.state": "State",
  "admin.settings.api_keys.as_an_address": "As an address",
  "admin.settings.api_keys.make_a_key": "Make a key",
  "admin.settings.api_keys.who_it_is_for": "Who it is for",
  "admin.settings.api_keys.its_limits": "Its limits",
  "admin.settings.api_keys.making": "Making…",
  "admin.settings.api_keys.make_the_key": "Make the key",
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
  "admin.settings.backups.at_least": "at least",
  "admin.settings.backups.about": "about",
  "admin.settings.backups.s": "s",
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
  "admin.settings.backups.download_the_backup": "Download the backup:",
  "admin.settings.backups.stop": "Stop",
  "admin.settings.backups.this_page_fetches_the_parts":
    "This page fetches the parts one after another, in this browser (the link works only here). Where the browser allows it, you choose a folder once and every part is saved into it; otherwise each part is saved as a download, and the browser may ask once to allow several downloads. Keep this page open until it says all are saved.",
  "admin.settings.backups.the_download": "The download",
  "admin.settings.backups.a_backup_holds_every_private":
    "A backup holds every private record, donor detail and person's account. Keep it somewhere private, away from this server.",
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
  "admin.settings.custom_roles.1_grant": "1 grant",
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
  "admin.settings.dublin_core_editor.record": "record",
  "admin.settings.dublin_core_editor.records": "records",
  "admin.settings.dublin_core_editor.that_is_too_many_to":
    "That is too many to list one by one, so check the mapping itself before you save. If records are published or unpublished meanwhile, you will be asked again with the new number.",
  "admin.settings.dublin_core_editor.save_mapping": "Save mapping",
  "admin.settings.dublin_core_editor.back_to_the_template": "Back to the template",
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
  "admin.settings.identifier_types.record": "record",
  "admin.settings.identifier_types.records": "records",
  "admin.settings.identifier_types.carries_a_number": "carries a number",
  "admin.settings.identifier_types.carry_numbers": "carry numbers",
  "admin.settings.identifier_types.that_is_too_many_to":
    " That is too many to list one by one: saving confirms that number, and asks again if it has changed meanwhile.",
  "admin.settings.identifier_types.show_these_records": "Show these records",
  "admin.settings.identifier_types.the_list_of_published_records":
    "The list of published records this takes off has changed since you last looked (a record was published or changed meanwhile). ",
  "admin.settings.identifier_types.now_1_published_record_would":
    "Now: 1 published record would show as not available on public sites until its number is fixed.",
  "admin.settings.identifier_types.show_the_records_this_takes": "Show the records this takes off",
  "admin.settings.identifier_types.create_id_number_type": "Create ID number type",
  "admin.settings.identifier_types.save_id_number_type": "Save ID number type",
  "admin.settings.map_settings.loading": "Loading…",
  "admin.settings.map_settings.maps": "Maps",
  "admin.settings.map_settings.a_page_s_map_block":
    "A page's map block shows its places on map tiles from the provider chosen here. The provider's server sees the address of everyone who views a page with a map, so say so in the site's privacy notice. Without a provider, a map block shows only its list of places.",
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
  "admin.settings.record_links.a_record_that_can_t":
    "A record that can't be opened now (it may have been deleted or moved).",
  "admin.settings.record_links.loading": "Loading…",
  "admin.settings.record_links.record": "record",
  "admin.settings.record_links.records": "records",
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
  "admin.settings.site_public_path.save_address": "Save address",
  "admin.settings.site_public_path.cancel": "Cancel",
  "admin.settings.site_public_path.this_site_has_no_public": "This site has no public address yet.",
  "admin.settings.site_public_path.give_it_an_address": "Give it an address",
  "admin.settings.site_public_path.change_address": "Change address",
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
  "admin.settings.system_problems.problems": "Problems",
  "admin.settings.system_problems.errors_and_failed_checks_oculus":
    "Errors and failed checks Oculus noticed in itself. They hold only where something went wrong and in which part of the code, never records, people or what anyone typed.",
  "admin.settings.system_problems.run_the_checks_now": "Run the checks now",
  "admin.settings.system_problems.show": "Show",
  "admin.settings.system_problems.check_results": "Check results",
  "admin.settings.system_problems.loading": "Loading…",
  "admin.settings.system_problems.no_problems_recorded": "No problems recorded.",
  "admin.settings.system_problems.s": "s",
  "admin.settings.system_problems.hide_details": "Hide details",
  "admin.settings.system_problems.details": "Details",
  "admin.settings.system_problems.code_locations": "Code locations",
  "admin.settings.system_problems.state": "State",
  "admin.settings.system_problems.note": "Note",
  "admin.settings.system_problems.save": "Save",
  "admin.settings.system_problems.ask_claude_to_diagnose": "Ask Claude to diagnose",
  "admin.settings.system_problems.report_to_oculus_developers_opens":
    "Report to Oculus developers (opens GitHub; you review it before sending)",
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
  "admin.settings.template_editor.record": "record",
  "admin.settings.template_editor.records": "records",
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
  "admin.settings.time_zone.loading": "Loading…",
  "admin.settings.time_zone.time_zone": "Time zone",
  "admin.settings.time_zone.an_access_restriction_that_ends":
    "An access restriction that ends on a date ends when that day begins in this time zone.",
  "admin.settings.time_zone.change_the_time_zone": "Change the time zone",
  "admin.settings.time_zone.new_time_zone": "New time zone",
  "admin.settings.time_zone.an_area_and_a_place":
    "An area and a place, such as America/Chicago, America/New_York or Europe/London, or UTC.",
  "admin.settings.updates.updates": "Updates",
  "admin.settings.updates.the_update_job_hasn_t":
    "The update job hasn't run yet. Add it to the host's scheduled jobs (cron), as deploy/siteground/README.md says, and this shows its first check within half an hour.",
  "admin.settings.updates.the_update_job_s_status":
    "The update job's status can't be read. Look at ~/oculus-update.log on the server.",
  "admin.settings.updates.the_update_job_hasn_t_2":
    "The update job hasn't run since then. Check the host's scheduled jobs (cron).",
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
  "admin.settings.updates.hour": "hour",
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
  "admin.shares.site_showings_panel.show_on_these_sites": "Show on these sites",
  "admin.shares.site_showings_panel.a_published_record_always_shows":
    "A published record always shows on its home site. Tick other sites of this organization to show it there too, as the public sees it here: never staff-only fields. Unpublishing it takes it off every site.",
  "admin.shares.site_showings_panel.loading_the_sites_it_shows": "Loading the sites it shows on…",
  "admin.shares.site_showings_panel.only_a_published_record_is":
    "Only a published record is shown on other sites. Publish it first.",
  "admin.shares.site_showings_panel.sites_this_record_shows_on": "Sites this record shows on",
  "admin.shares.site_showings_panel.home_site_always_shown": " (home site, always shown)",
  "admin.sitedesign.exhibits_tab.loading": "Loading…",
  "admin.sitedesign.exhibits_tab.exhibits": "Exhibits",
  "admin.sitedesign.exhibits_tab.an_exhibit_tells_a_story":
    "An exhibit tells a story across the site's own pages: a cover page, then its pages in order, each with the exhibit's own menu. Make the pages on the Pages tab first. Records show on them only while they are public on this site.",
  "admin.sitedesign.exhibits_tab.this_site_has_no_pages":
    "This site has no pages yet. Add an exhibit's pages on the Pages tab.",
  "admin.sitedesign.exhibits_tab.this_site_has_no_exhibits": "This site has no exhibits yet.",
  "admin.sitedesign.exhibits_tab.the_site_s_exhibits": "The site's exhibits",
  "admin.sitedesign.exhibits_tab.exhibit": "Exhibit",
  "admin.sitedesign.exhibits_tab.pages": "Pages",
  "admin.sitedesign.exhibits_tab.on_view": "On view",
  "admin.sitedesign.exhibits_tab.actions": "Actions",
  "admin.sitedesign.exhibits_tab.this_exhibit_needs_fixing_choose":
    "This exhibit needs fixing: choose Edit.",
  "admin.sitedesign.exhibits_tab.no_days_set": "No days set",
  "admin.sitedesign.exhibits_tab.add_an_exhibit": "Add an exhibit",
  "admin.sitedesign.exhibits_tab.title": "Title",
  "admin.sitedesign.exhibits_tab.cover_page": "Cover page",
  "admin.sitedesign.exhibits_tab.the_page_the_exhibit_opens":
    "The page the exhibit opens on: its blocks are the cover.",
  "admin.sitedesign.exhibits_tab.its_pages_in_the_order": "Its pages, in the order they are read:",
  "admin.sitedesign.exhibits_tab.no_pages_yet": "No pages yet.",
  "admin.sitedesign.exhibits_tab.move_up": "Move up",
  "admin.sitedesign.exhibits_tab.move_down": "Move down",
  "admin.sitedesign.exhibits_tab.take_out": "Take out",
  "admin.sitedesign.exhibits_tab.a_page_to_add": "A page to add",
  "admin.sitedesign.exhibits_tab.add_the_page": "Add the page",
  "admin.sitedesign.exhibits_tab.summary_optional": "Summary (optional)",
  "admin.sitedesign.exhibits_tab.plain_text_shown_on_the":
    "Plain text, shown on the cover under its title.",
  "admin.sitedesign.exhibits_tab.on_view_from_optional": "On view from (optional)",
  "admin.sitedesign.exhibits_tab.a_day_written_yyyy_mm":
    "A day written YYYY-MM-DD, such as 2026-03-01.",
  "admin.sitedesign.exhibits_tab.on_view_until_optional": "On view until (optional)",
  "admin.sitedesign.exhibits_tab.shown_on_the_cover_the":
    "Shown on the cover. The exhibit stays online after it.",
  "admin.sitedesign.exhibits_tab.exhibits_saved_in_the_draft":
    "Exhibits saved in the draft. Publish to show them.",
  "admin.sitedesign.exhibits_tab.save_exhibits": "Save exhibits",
  "admin.sitedesign.field_display.loading": "Loading…",
  "admin.sitedesign.field_display.fields_shown": "Fields shown",
  "admin.sitedesign.field_display.turn_a_field_off_to":
    "Turn a field off to leave it out of this site's public pages and the data they send. Staff-only fields are never shown and aren't listed here; the rights statement always shows.",
  "admin.sitedesign.field_display.no_template_has_a_public": "No template has a public field yet.",
  "admin.sitedesign.field_display.fields_saved_in_the_draft":
    "Fields saved in the draft. Publish to show the change.",
  "admin.sitedesign.field_display.save_fields_shown": "Save fields shown",
  "admin.sitedesign.headers_footers_tab.loading": "Loading…",
  "admin.sitedesign.headers_footers_tab.headers_and_footers": "Headers and Footers",
  "admin.sitedesign.headers_footers_tab.this_site_has_one_header":
    "This site has one header and one footer, shown on every public page. A record shows in a link only while it is public on this site.",
  "admin.sitedesign.headers_footers_tab.notice": "Notice",
  "admin.sitedesign.headers_footers_tab.notice_text": "Notice text",
  "admin.sitedesign.headers_footers_tab.starts": "Starts",
  "admin.sitedesign.headers_footers_tab.ends": "Ends",
  "admin.sitedesign.headers_footers_tab.item_page_tabs": "Item page tabs",
  "admin.sitedesign.headers_footers_tab.type": "'{'type'}'",
  "admin.sitedesign.headers_footers_tab.first_tab": "First tab",
  "admin.sitedesign.headers_footers_tab.usually_about_this_type": "Usually: About this '{'type'}'",
  "admin.sitedesign.headers_footers_tab.second_tab": "Second tab",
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
  "admin.sitedesign.links.label": "Label",
  "admin.sitedesign.links.goes_to": "Goes to",
  "admin.sitedesign.links.the_page": "The page",
  "admin.sitedesign.links.this_site_has_no_pages": "This site has no pages yet",
  "admin.sitedesign.links.choose_a_page": "Choose a page",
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
  "admin.sitedesign.open_site.view_the_site_with_the": "View the site with the edit bar",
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
  "admin.sitedesign.pages_tab.this_site_has_no_pages": "This site has no pages yet.",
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
  "admin.sitedesign.pages_tab.that_page": "that page",
  "admin.sitedesign.pages_tab.those_pages": "those pages",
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
  "admin.sitedesign.redirects_tab.1_redirect": "1 redirect",
  "admin.sitedesign.redirects_tab.goes_to": "Goes to",
  "admin.sitedesign.redirects_tab.changed": "Changed",
  "admin.sitedesign.redirects_tab.actions": "Actions",
  "admin.sitedesign.redirects_tab.show_more_redirects": "Show more redirects",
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
  "admin.sitedesign.starter_themes.more_themes": "More themes",
  "admin.sitedesign.starter_themes.themes_that_come_with_oculus":
    "Themes that come with Oculus and aren't installed yet. Installing one lets every site choose it; nothing changes on a site until its managers choose it.",
  "admin.sitesettings.rights_choices_section.rights_choices": "Rights choices",
  "admin.sitesettings.rights_choices_section.the_rights_statements_and_licenses":
    "The rights statements and licenses this site's editors can choose for a record. Untick the ones this site doesn't use. Records that already have one you hide keep it.",
  "admin.sitesettings.rights_choices_section.leave_at_least_one_ticked":
    "Leave at least one ticked, so editors have something to choose.",
  "admin.sitesettings.rights_choices_section.saved_editors_see_the_new":
    "Saved. Editors see the new list at once.",
  "admin.sitesettings.rights_choices_section.save_rights_choices": "Save rights choices",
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
  "admin.storage.boxes.s": "s",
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
  "admin.storage.labels.label_stock": "Label stock",
  "admin.storage.labels.start_at_label": "Start at label",
  "admin.storage.labels.download_the_label_pdf": "Download the label (PDF)",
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
  "admin.storage.storage_panel.done": "Done: ",
  "admin.storage.storage_panel.it_would": "It would ",
  "admin.storage.storage_panel.made": "made",
  "admin.storage.storage_panel.make": "make",
  "admin.storage.storage_panel.s": "s",
  "admin.storage.storage_panel.placed": "placed",
  "admin.storage.storage_panel.place": "place",
  "admin.storage.storage_panel.new_containers": "New containers",
  "admin.storage.storage_panel.left_for_you_to_place": "Left for you to place:",
  "admin.storage.storage_panel.not_placed": "Not placed",
  "admin.storage.storage_panel.a_record": "A record",
  "admin.storage.storage_panel.storage": "Storage",
  "admin.storage.storage_panel.no_location_recorded_yet": "No location recorded yet.",
  "admin.storage.storage_panel.away_from_its_usual_place": " (away from its usual place)",
  "admin.storage.storage_panel.calculate_extent": "Calculate extent",
  "admin.storage.storage_panel.none_of_this_or_what":
    "None of this or what is filed under it is in a container yet.",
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
  "admin.wizard.unfinished_wizards.wizards": "Wizards",
  "admin.wizard.unfinished_wizards.start_one": "Start one",
  "admin.wizard.unfinished_wizards.unfinished_wizards": "Unfinished wizards",
  "admin.wizard.unfinished_wizards.loading": "Loading…",
  "admin.wizard.unfinished_wizards.none_wizards_you_stop_before":
    "None. Wizards you stop before saving are kept here.",
  "admin.wizard.unfinished_wizards.delete": "Delete",
  "admin.wizard.wizard.unfinished_wizards": "Unfinished wizards",
  "admin.wizard.wizard.loading": "Loading…",
  "admin.wizard.wizard.open_it": "Open it",
  "admin.wizard.wizard.start_another": "Start another",
  "admin.wizard.wizard.use_the_full_form_instead": "Use the full form instead",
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
  "admin.wizard.wizard.it": "it",
  "admin.wizard.wizard.them": "them",
  "admin.wizard.wizard.checking_for_possible_duplicates": "Checking for possible duplicates…",
  "admin.wizard.wizard.a_record_with_a_similar": "A record with a similar name is already here:",
  "admin.wizard.wizard.records_with_similar_names_are":
    "Records with similar names are already here:",
  "admin.wizard.wizard.save_as_a_draft_record": "Save as a draft record",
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
    "No second storage location is set, so each stored file has one copy, on this server: one failed disk could lose them all. Ask whoever runs the server to set OCULUS_SECOND_COPY_DIR to an empty folder on another disk, a network share or a storage bucket mounted as a folder. Oculus then copies every stored file there and checks those copies on the same cycle.",
  "preservation.fixity.second_problem":
    "A second storage location is set but can't be used, so no second copies are being made: {problem, select, folder_missing {its folder doesn't exist (if it is on another disk or a share, it may not be mounted).} folder_lost {it has lost Oculus's mark although copies are recorded there (its disk may not be mounted).} folder_not_ours {it holds other files; Oculus only fills an empty folder.} folder_shared {it is marked as another Oculus install's.} folder_same_disk {it is an empty folder on the files folder's own disk, often a disk that isn't mounted.} folder_stalled {it didn't answer in time (a network share or disk may have stopped responding).} other {its folder isn't one Oculus may use.}} System settings › Health says how to fix it.",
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
    "When the other copy is good, copy it over the damaged one (the second location keeps the files folder's layout). Oculus never does this by itself; a second copy found missing is copied there again by the background job.",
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
  // Publishing a record with a recording that has no captions (T-141e2, D-522).
  "records.no_captions.title": "Publish without captions?",
  "records.no_captions.lead":
    "People who are deaf or hard of hearing follow a recording through its captions. You can add them on the recording's Play panel, or publish now and add them later.",
  "records.no_captions.confirm": "Publish anyway",
  "records.no_captions.cancel": "Don't publish yet",
  "adjust.straighten_group": "Straighten",
  "adjust.straighten": "Straighten (degrees clockwise, -10 to 10; a crop is taken off)",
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
    "A secret ending in {hint} is stored. Leave this empty to keep it.",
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
  // The collection's MARC record beside its EAD finding aid (S-237).
  "public.item.marc": "MARC record (MARCXML)",
  // The exhibitions a published object was in (S-274).
  "public.item.exhibitions": "Exhibition history",
  "public.item.exhibition_dates": "{from} to {to}",
  "public.item.exhibition_from": "from {from}",
  // The collection's own recordings played on a public item page (T-141e1, D-523).
  "public.item.recordings": "Listen and watch",
  "public.item.recording_n": "Recording {n}",
  "public.item.recording_download":
    "This browser can't play the recording here. Download it instead.",
  "public.item.transcript": "Transcript",
  // A unit's finding aid as a PDF (T-152d).
  "public.item.print_finding_aid": "Print this finding aid (PDF)",
  // The page builder's video widget (T-131n).
  "public.builder.play_video": "Play the video: {title}",
  "public.builder.transcript": "Captions and transcript",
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
  "packs.reauth_reason": "To install a pack or a theme",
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
  "builder.pages.switch_all_lead":
    "{count, plural, one {# page still uses the simple editor.} other {# pages still use the simple editor.}} Switching moves each into the page builder, drawn the same; save, then publish, to keep it.",
  "builder.pages.switch_all": "Switch every page to the page builder",
  "builder.pages.switched_all":
    "Every page is now in the page builder. Save pages, then publish, to keep the switch.",
  // The simple block editor retired from Site Design (T-131u2, D-247).
  "builder.pages.simple_page":
    "This page still uses the simple editor ({count, plural, one {# block} other {# blocks}}), which is retired. Switch it to the page builder, drawn the same, to change what it shows.",
  "builder.pages.switch_page": "Switch this page to the page builder",
  "builder.pages.save_first": "Save pages first, then open it in the builder.",
  "builder.pages.fix_in_builder":
    "Something on this page needs fixing: open it in the builder, where each problem is shown on its element.",
  "builder.hf.built": "This is built in the page builder.",
  "builder.hf.open_header": "Build the header in the page builder",
  "builder.hf.open_footer": "Build the footer in the page builder",
  "builder.hf.open_built_header": "Open the header in the builder",
  "builder.hf.open_built_footer": "Open the footer in the builder",
  // The main menu's drop-downs (T-131v, D-516).
  "menus.heading_only": "Only a heading for its drop-down (no link of its own)",
  "menus.heading_label": "Heading",
  "menus.indent": "Into the drop-down above",
  "menus.indent_label": "Put {name} into the drop-down of the item above",
  "menus.outdent": "Out of the drop-down",
  "menus.outdent_label": "Take {name} out of the drop-down",
  "menus.remove": "Remove",
  "menus.remove_label": "Remove {name}",
  "menus.move_up": "Move up",
  "menus.move_down": "Move down",
  "menus.item_n": "Link {n}",
  "menus.drop_down_of": "The drop-down of {name}",
  "menus.sub_item": "{name} › {child}",
  "menus.add_sub": "Add a link to the drop-down of {name}",
  "menus.order": "The main menu's order",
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
  // Words from N8 (merged by train-M3-9).
  "public.books.title": "Books",
  "public.books.lead": "The library’s books, by title, with where to find each one.",
  "public.books.search_label": "Find a book by its title or call number",
  "public.books.search": "Search",
  "public.books.results": "Books matching “{q}”",
  "public.books.page_title": "Books, page {n}",
  "public.books.none": "No books have been published here yet.",
  "public.books.no_match": "No books match “{q}”.",
  "public.books.first_only": "Showing the first {n} matches. Type more to narrow them.",
  // "Do you know more about this item? · Report a problem" (T-196a).
  "public.message.link_more": "Do you know more about this item?",
  "public.message.link_problem": "Report a problem",
  "public.message.title": "Do you know more about this item?",
  "public.message.about": "About: {title}",
  "public.message.intro":
    "Send the people who look after this collection what you know, or tell them about a problem. They may contact you about it. Your name and contact details are never published.",
  "public.message.who_reads":
    "Only the staff who look after this site read what you send, and they keep it until they delete it.",
  "public.message.privacy": "Our privacy page says more.",
  "public.message.kind": "What is your message about?",
  "public.message.kind.know_more": "I know more about this (a name, date, place or story)",
  "public.message.kind.wrong": "Something is wrong (a correction)",
  "public.message.kind.broken": "A broken image or link",
  "public.message.kind.harmful": "Harmful or offensive content",
  "public.message.kind.privacy":
    "A privacy or takedown request (for example, a living person or a rights holder)",
  "public.message.name": "Your name",
  "public.message.email": "Your email address",
  "public.message.phone": "Your phone number",
  "public.message.message": "Your message",
  "public.message.how_known": "How do you know this?",
  "public.message.required": "(required)",
  "public.message.optional": "(optional)",
  "public.message.send": "Send",
  "public.message.problem.kind": "Choose what your message is about.",
  "public.message.problem.name": "Give your name, on one line.",
  "public.message.problem.email": "Give an email address such as name@example.org.",
  "public.message.problem.phone": "A phone number is digits, spaces and + ( ) - . only.",
  "public.message.problem.message": "Write your message: at most 5,000 characters.",
  "public.message.problem.how_known": "At most 2,000 characters.",
  "public.message.problem.again": "This message couldn't be sent. Try again.",
  "public.message.problem.too_soon": "Please check what you've written, then send it again.",
  "public.message.problem.expired":
    "This form was opened too long ago. Check it and send it again.",
  "public.message.problem.too_many":
    "Too many messages have been sent from here. Please try again later, or contact {site} another way.",
  "public.message.problem.site_full":
    "{site} has had as many messages as it can take today. Please try again tomorrow.",
  "public.message.sent_title": "Thank you",
  "public.message.sent":
    "Your message has reached {site}. They may contact you at the address you gave.",
  "public.message.already": "This message was already sent. There's no need to send it again.",
  "public.message.back": "Back to {title}",
  // Item messages, in the admin (T-196b).
  "frame.nav.item_messages": "Item messages",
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
  "settings.categories": "Kinds of setting",
  "settings.category.records": "Sites and records",
  "settings.category.people": "People and access",
  "settings.category.public": "Public sites",
  "settings.category.files": "Files and preservation",
  "settings.category.system": "System",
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
  "inventory.back": "All inventories",
  "inventory.open_lead": "Started {day}. Mark each item as you find it.",
  "inventory.finished_lead": "Finished {day}. This is the report; it can't be changed.",
  "inventory.of_place": "Place checked: {place}.",
  "inventory.counts":
    "Found in place: {found}. Found elsewhere: {elsewhere}. Missing: {missing}. Not checked yet: {waiting}.",
  "inventory.skipped":
    "Records left off because they belong to another site, are away from the organization, or can't be seen: {count}.",
  "inventory.mark_found": "Mark items found",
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
  "deleted.confirm_no_links": "Every link it had still points at a living record.",
  "deleted.confirm_links": "Links to records deleted since will be dropped: {links}.",
  "deleted.dropped_field": "{field} ({count})",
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
  "wizard.plain.item_kind.question": "What kind of thing is it?",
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
});
