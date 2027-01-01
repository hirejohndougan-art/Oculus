/**
 * The audit trail (T-048): the organization's change log, newest first,
 * as far as the person may see it (the server filters, D-084), filtered by
 * person, record and dates, a page at a time. System managers also see
 * installs and rollbacks of Oculus itself (T-060a).
 */
import { useState, type SubmitEvent } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { t } from "../i18n";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import type { TemplateSummary } from "../records/model";
import { fieldLabel } from "../shares/model";
import styles from "./People.module.css";
import { grantText, refused, siteNames, usePeople, useRoleNames, type RoleNames } from "./shared";
import { PERMISSION_NAMES, ROLE_NAMES, when, type AuditEntry, type AuditPage } from "./types";

interface Filter {
  readonly person: string;
  readonly record: string;
  readonly from: string;
  readonly to: string;
}

const EMPTY: Filter = { person: "", record: "", from: "", to: "" };

/**
 * The moment `day` (YYYY-MM-DD) begins where the reader is, `after` days on,
 * as the server takes a time. The lines show the reader's own days, so the
 * filter must too: a day on the server is London's (S-1960).
 */
export function dayStart(day: string, after = 0): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (m === null) return day;
  const start = new Date(2000, 0, 1);
  start.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + after);
  return start.toISOString();
}

function query(filter: Filter, after: string | null): string {
  const params = new URLSearchParams();
  if (filter.person !== "") params.set("person", filter.person);
  if (filter.record.trim() !== "") params.set("record", filter.record.trim().toLowerCase());
  if (filter.from !== "") params.set("from", dayStart(filter.from));
  if (filter.to !== "") params.set("to", dayStart(filter.to, 1));
  if (after !== null) params.set("after", after);
  params.set("limit", "50");
  return `/api/audit?${params.toString()}`;
}

const ACTIONS: Readonly<Record<string, string>> = {
  get save() {
    return t("admin.people.audit.saved");
  },
  get delete() {
    return t("admin.people.audit.deleted");
  },
  get submit_for_review() {
    return t("admin.people.audit.sent_for_review");
  },
  get return_to_draft() {
    return t("admin.people.audit.returned_to_draft");
  },
  get publish() {
    return t("admin.people.audit.published");
  },
  get withdraw() {
    return t("admin.people.audit.unpublished");
  },
};

const EVENTS: Readonly<Record<string, string>> = {
  get invited() {
    return t("admin.people.audit.invited");
  },
  get invitation_withdrawn() {
    return t("people.audit.invitation_withdrawn");
  },
  get account_disabled() {
    return t("admin.people.audit.disabled_the_account_of");
  },
  get account_enabled() {
    return t("admin.people.audit.enabled_the_account_of");
  },
  get role_granted() {
    return t("admin.people.audit.gave_a_role_to");
  },
  get role_revoked() {
    return t("admin.people.audit.removed_a_role_from");
  },
  get second_factor_reset() {
    return t("admin.people.audit.reset_two_step_sign_in_of");
  },
  get password_reset_sent() {
    return t("admin.people.audit.sent_a_password_reset_link_to");
  },
  get sessions_ended() {
    return t("admin.people.audit.signed_out_everywhere");
  },
  get system_manager_made() {
    return t("admin.people.audit.made_a_system_manager");
  },
  get system_manager_grant_asked() {
    return t("admin.people.audit.asked_to_make_a_system_manager");
  },
  get system_manager_grant_cancelled() {
    return t("admin.people.audit.cancelled_making_a_system_manager");
  },
  get system_manager_removal_asked() {
    return t("admin.people.audit.asked_to_remove_a_system_manager");
  },
  get system_manager_removal_cancelled() {
    return t("admin.people.audit.cancelled_removing_a_system_manager");
  },
  get system_manager_demoted() {
    return t("admin.people.audit.demoted_a_system_manager");
  },
};

const SYSTEM_EVENTS: Readonly<Record<string, string>> = {
  get update_installed() {
    return t("admin.people.audit.installed_oculus");
  },
  get update_rolled_back() {
    return t("admin.people.audit.went_back_to_oculus");
  },
};

/** The parts of a record that aren't its template's fields, as the record's page names them (S-3710). */
const RECORD_PARTS: Readonly<Record<string, string>> = {
  get siteId() {
    return t("audit.part.site");
  },
  get templateKey() {
    return t("audit.part.template");
  },
  get workflowState() {
    return t("audit.part.status");
  },
  get recordTypeKey() {
    return t("audit.part.record_type");
  },
  get coordinates() {
    return t("audit.part.position");
  },
  get parentId() {
    return t("audit.part.parent");
  },
};

/** A purge step's change (S-052). */
const FILE_EVENTS: Readonly<Record<string, string>> = {
  get files_trashed() {
    return t("admin.people.audit.moved_removed_files_to_the_trash");
  },
  get files_deleted() {
    return t("admin.people.audit.deleted_removed_files_from_the_trash");
  },
  get files_restored() {
    return t("admin.people.audit.put_files_back_from_the_trash");
  },
};

/** What a definition line is about (S-064). */
const SUBJECTS: Readonly<Record<string, string>> = {
  get identifier_type() {
    return t("admin.people.audit.the_identifier_type");
  },
  get term() {
    return t("admin.people.audit.the_term");
  },
  get site() {
    return t("admin.people.audit.the_site");
  },
  get storage_levels() {
    return t("admin.people.audit.the_storage_levels");
  },
  get storage_location() {
    return t("admin.people.audit.the_storage_location");
  },
  get dublin_core_mapping() {
    return t("admin.people.audit.the_dublin_core_mapping_of_template");
  },
  get system_settings() {
    return t("admin.people.audit.the_system_settings");
  },
  get theme() {
    return t("admin.people.audit.the_theme");
  },
  get site_theme() {
    return t("admin.people.audit.the_theme_settings_of_the_site");
  },
  get container_profile() {
    return t("admin.people.audit.the_container_profile");
  },
  get relationship_type() {
    return t("admin.people.audit.the_relationship_type");
  },
  get pack() {
    return t("admin.people.audit.the_pack");
  },
};

const SHARE_STEPS: Readonly<Record<string, string>> = {
  get offered() {
    return t("admin.people.audit.offered_to_share");
  },
  get accepted() {
    return t("admin.people.audit.accepted_the_share_of");
  },
  get declined() {
    return t("admin.people.audit.declined_the_share_of");
  },
  get withdrawn() {
    return t("admin.people.audit.withdrew_the_share_of");
  },
  get removed() {
    return t("admin.people.audit.removed_the_share_of");
  },
  get deleted() {
    return t("admin.people.audit.ended_the_share_record_deleted_of");
  },
  get moved() {
    return t("admin.people.audit.ended_the_share_record_moved_of");
  },
};

/** A site's public access line (T-080f4). */
const PUBLIC_ACCESS_EVENTS: Readonly<Record<string, string>> = {
  get open() {
    return t("admin.people.audit.opened_to_the_public");
  },
  get password() {
    return t("admin.people.audit.asked_visitors_for_the_password_on");
  },
  get restricted() {
    return t("admin.people.audit.closed_to_the_public");
  },
};

/** A site password line (T-019d3): what happened to which site's password. */
const SITE_PASSWORD_EVENTS: Readonly<Record<string, string>> = {
  get password_set() {
    return t("admin.people.audit.set_the_password_of");
  },
  get password_removed() {
    return t("admin.people.audit.removed_the_password_of");
  },
  get unlock_failed() {
    return t("admin.people.audit.typed_a_wrong_password_for");
  },
  get unlocked() {
    return t("admin.people.audit.entered_the_password_of");
  },
};

function recordName(title: string | null): string {
  return title === null ? t("admin.people.audit.a_deleted_record") : `“${title}”`;
}

/** A record's TK and BC Labels set (S-509): how many it carries now, or none. */
export function recordLabelsText(entry: Extract<AuditEntry, { type: "record_labels" }>): string {
  const record = recordName(entry.title);
  return entry.count === 0
    ? t("audit.record_labels.cleared", { record })
    : t("audit.record_labels.set", { record, count: entry.count });
}

/** A community record beside a record, or an invitation to write one (T-174): never its words. */
export function communityRecordText(
  entry: Extract<AuditEntry, { type: "community_record" }>,
): string {
  return t(`audit.community_record.${entry.action}`, {
    who: entry.credit,
    record: recordName(entry.title),
  });
}

/** A page's text changes (S-394): which page of which record, and what happened. */
export function pageTextText(entry: Extract<AuditEntry, { type: "page_text" }>): string {
  const values = { page: String(entry.page), record: recordName(entry.title) };
  switch (entry.kind) {
    case "added":
      return entry.source === "machine"
        ? t("audit.page_text.read", values)
        : t("audit.page_text.added", values);
    case "replaced":
      return t("audit.page_text.replaced", values);
    case "published":
      return t("audit.page_text.published", values);
    case "unpublished":
      return t("audit.page_text.unpublished", values);
    case "removed":
      return t("audit.page_text.removed", values);
    default:
      return t("audit.page_text.removed_with_file", values);
  }
}

/**
 * A held file change's step (S-112): what was asked, or what was decided,
 * for which file on which record.
 */
export function fileHoldText(entry: Extract<AuditEntry, { type: "file_hold" }>): string {
  const file = entry.fileName === null ? t("admin.people.audit.a_file") : `“${entry.fileName}”`;
  const record = recordName(entry.title);
  const adding = entry.change !== "remove";
  switch (entry.kind) {
    case "asked":
      return adding
        ? t("admin.people.audit.added_file_to_record_held_for", { file, record })
        : t("admin.people.audit.asked_to_remove_file_from_record", { file, record });
    case "approved":
      return adding
        ? t("admin.people.audit.approved_adding_file_to_record", { file, record })
        : t("admin.people.audit.approved_removing_file_from_record", { file, record });
    case "rejected":
      return adding
        ? t("admin.people.audit.rejected_adding_file_to_record", { file, record })
        : t("admin.people.audit.rejected_removing_file_from_record_it", { file, record });
    case "withdrawn":
      return adding
        ? t("admin.people.audit.took_back_adding_file_to_record", { file, record })
        : t("admin.people.audit.took_back_removing_file_from_record", { file, record });
    case "closed":
      return t("admin.people.audit.closed_the_waiting_what_of_file", {
        what: adding ? t("admin.people.audit.addition") : t("admin.people.audit.removal"),
        file,
      });
    default:
      return t("admin.people.audit.changed_the_held_file_file_on", { file, record });
  }
}

/**
 * A recording's track change (S-361), or what was asked and decided of one
 * held for approval (S-523).
 */
export function trackText(entry: Extract<AuditEntry, { type: "track" }>): string {
  const kind = ["captions", "subtitles", "descriptions", "chapters"].includes(entry.trackKind)
    ? t(`admin.records.track_holds.kind_${entry.trackKind}`)
    : entry.trackKind;
  const which = t("admin.people.audit.the_kind_entry_what", {
    kind,
    entry: entry.label,
    what: entry.language === "" ? "" : ` (${entry.language})`,
  });
  const held = {
    asked_add: "admin.people.audit.track_asked_add",
    asked_replace: "admin.people.audit.track_asked_replace",
    asked_remove: "admin.people.audit.track_asked_remove",
    approved: "admin.people.audit.track_approved",
    rejected: "admin.people.audit.track_rejected",
    withdrawn: "admin.people.audit.track_withdrawn",
    closed: "admin.people.audit.track_closed",
  } as const;
  if (Object.hasOwn(held, entry.kind)) {
    return t(held[entry.kind as keyof typeof held], {
      track: which,
      record: recordName(entry.title),
    });
  }
  const said =
    entry.kind === "added"
      ? "admin.people.audit.track_added"
      : entry.kind === "replaced"
        ? "admin.people.audit.track_changed"
        : entry.kind === "removed_with_file"
          ? "admin.people.audit.track_removed_with_file"
          : "admin.people.audit.track_removed";
  return t(said, { track: which, record: recordName(entry.title) });
}

function definitionText(
  entry: Extract<AuditEntry, { type: "definition" }>,
  sites: ReadonlyMap<string, string>,
): string {
  if (entry.action === "deleted") {
    return t("audit.pack_removed", { name: entry.name ?? entry.key ?? "" });
  }
  const verb =
    entry.subject === "theme"
      ? entry.action === "created"
        ? t("admin.people.audit.installed")
        : t("admin.people.audit.installed_a_new_version_of")
      : entry.action === "created"
        ? entry.subject === "site_theme"
          ? t("admin.people.audit.set")
          : t("admin.people.audit.added")
        : t("admin.people.audit.changed");
  const subject = SUBJECTS[entry.subject] ?? entry.subject;
  const name =
    entry.name ??
    ((entry.subject === "site" || entry.subject === "site_theme") && entry.key !== null
      ? sites.get(entry.key)
      : undefined) ??
    entry.key;
  return name === null ? `${verb} ${subject}` : `${verb} ${subject} “${name}”`;
}

/** A virus scan event (S-072): the file by its name and record, never its contents. */
/** A picture's adjustments set or reset (S-437b5): what changed, as a short list. */
export function imageAdjustmentText(
  entry: Extract<AuditEntry, { type: "image_adjustment" }>,
): string {
  const record = recordName(entry.title);
  if (entry.reset) return t("audit.image_adjustment.reset", { record });
  const a = entry.adjust;
  if (a === null) return t("audit.image_adjustment.unreadable", { record });
  const changes: string[] = [];
  if (a.turns === 1) changes.push(t("audit.image_adjustment.turned_right"));
  if (a.turns === 2) changes.push(t("audit.image_adjustment.turned_half"));
  if (a.turns === 3) changes.push(t("audit.image_adjustment.turned_left"));
  if (a.flip) changes.push(t("audit.image_adjustment.flipped"));
  if (a.crop !== undefined) changes.push(t("audit.image_adjustment.cropped"));
  if (a.greyscale || a.invert || a.brightness !== 0 || a.contrast !== 0 || a.levels !== undefined) {
    changes.push(t("audit.image_adjustment.toned"));
  }
  if (changes.length === 0) return t("audit.image_adjustment.unreadable", { record });
  return t("audit.image_adjustment.set", {
    record,
    changes: changes.join(t("audit.image_adjustment.list_separator")),
  });
}

function scanText(entry: Extract<AuditEntry, { type: "scan" }>): string {
  if (entry.kind === "rescan") {
    const n = entry.queued ?? 0;
    return t("admin.people.audit.asked_for_every_file_to_be", { n });
  }
  const others =
    entry.files > 1
      ? ` ${t("admin.people.audit.and_files_number_other_what_with", { files: entry.files - 1 })}`
      : "";
  const file =
    entry.fileName !== null
      ? t("admin.people.audit.file_name_on_title_others", {
          fileName: entry.fileName,
          title: recordName(entry.title),
          others,
        })
      : (entry.deedFiles ?? 0) > 0
        ? t("admin.people.audit.a_deed_file")
        : (entry.siteLogos ?? 0) > 0
          ? t("admin.people.audit.a_site_logo")
          : t("admin.people.audit.a_file_since_removed");
  return entry.kind === "released"
    ? t("admin.people.audit.released_file_from_quarantine_to_be", { file })
    : t("admin.people.audit.quarantined_file_the_virus_scanner_found", {
        file,
        signature: entry.signature ?? t("admin.people.audit.something"),
      });
}

/** A custom role made, changed or deleted (T-041g2), in words. */
function customRoleText(
  entry: Extract<AuditEntry, { type: "custom_role" }>,
  roles: RoleNames,
): string {
  const role = t("admin.people.audit.the_role_entry", { entry: entry.label });
  if (entry.kind === "role_deleted") {
    if (entry.grants === 0) return t("admin.people.audit.deleted_role_which_nobody_held", { role });
    const moved = t("admin.people.audit.n_grants_of_it", { grants: entry.grants });
    return t("admin.people.audit.deleted_role_moved_moved_to_what", {
      role,
      moved,
      what:
        entry.movedTo === null
          ? t("admin.people.audit.another_role")
          : t("admin.people.audit.the_role_moved_to", {
              movedTo:
                ROLE_NAMES[entry.movedTo] ?? `“${roles.get(entry.movedTo) ?? entry.movedTo}”`,
            }),
    });
  }
  const held =
    entry.grants === 0
      ? t("admin.people.audit.nobody_held_it")
      : t("admin.people.audit.held_through_n_grants", { grants: entry.grants });
  return `${entry.kind === "role_created" ? t("admin.people.audit.made") : t("admin.people.audit.changed")} ${role} (${held})`;
}

const DEED_NOW: Readonly<Record<string, string>> = {
  get missing() {
    return t("admin.people.audit.deed_missing");
  },
  get sent() {
    return t("admin.people.audit.sent_to_the_donor");
  },
  get signed() {
    return t("admin.people.audit.deed_signed");
  },
  get not_needed() {
    return t("admin.people.audit.not_needed");
  },
};

/** "Marked the deed of gift for accession 2026.014 signed (signed on 2026-03-20; it was sent to the donor)". */
function deedText(entry: Extract<AuditEntry, { type: "deed" }>): string {
  const number =
    entry.number === null
      ? t("admin.people.audit.an_accession")
      : t("admin.people.audit.accession_number", { number: entry.number });
  const to = DEED_NOW[entry.to] ?? entry.to;
  const day =
    entry.signedOn === null
      ? null
      : t("admin.people.audit.signed_on_signed_on", { signedOn: entry.signedOn });
  // The status stayed: only the signing day was corrected or taken off.
  if (entry.from === entry.to) {
    return t("admin.people.audit.changed_the_signing_day_of_the", {
      number,
      day: day ?? t("admin.people.audit.no_day_now"),
    });
  }
  const was =
    entry.from === null
      ? null
      : t("admin.people.audit.it_was_from", { from: DEED_NOW[entry.from] ?? entry.from });
  const notes = [day, was].filter((n) => n !== null);
  return t("admin.people.audit.marked_the_deed_of_gift_for", {
    number,
    to,
    what: notes.length === 0 ? "" : ` (${notes.join("; ")})`,
  });
}

function what(entry: AuditEntry, sites: ReadonlyMap<string, string>, roles: RoleNames): string {
  if (entry.type === "definition") return definitionText(entry, sites);
  if (entry.type === "cultural_protocol") {
    return t(`audit.cultural_protocol.${entry.action}`, {
      name: entry.name,
      record: recordName(entry.title),
      site: (entry.siteId === null ? undefined : sites.get(entry.siteId)) ?? t("audit.a_site"),
    });
  }
  if (entry.type === "record_labels") return recordLabelsText(entry);
  if (entry.type === "community_record") return communityRecordText(entry);
  if (entry.type === "staff_profile") {
    return t(`audit.staff_profile.${entry.action}`, {
      name: entry.name,
      former: entry.formerName,
    });
  }
  if (entry.type === "personnel") {
    return t(`audit.personnel.${entry.action}`, {
      name: entry.name,
      site: sites.get(entry.siteId) ?? t("audit.a_site"),
    });
  }
  if (entry.type === "site_rights_choices") {
    const site = sites.get(entry.siteId) ?? t("admin.people.audit.a_site");
    const n = entry.hiddenCount;
    return t("admin.people.audit.changed_the_rights_choices_of_site", {
      site,
      what: n === 0 ? t("admin.people.audit.none") : String(n),
    });
  }
  if (entry.type === "site_footer_credit") {
    const site = sites.get(entry.siteId) ?? t("admin.people.audit.a_site");
    return t("admin.people.audit.what_powered_by_oculus_in_the", {
      what: entry.shown ? t("admin.people.audit.showed") : t("admin.people.audit.hid"),
      site,
    });
  }
  if (entry.type === "site_languages") {
    return t("audit.site_languages", {
      site: sites.get(entry.siteId) ?? t("audit.a_site"),
      offered: entry.offered.join(", "),
      language: entry.default,
    });
  }
  if (entry.type === "site_advanced_design") {
    const site = sites.get(entry.siteId) ?? t("admin.people.audit.a_site");
    return t("admin.people.audit.turned_advanced_design_what_for_site", {
      what: entry.enabled ? t("admin.people.audit.on") : t("admin.people.audit.off"),
      site,
    });
  }
  if (entry.type === "site_public_access") {
    const site = sites.get(entry.siteId) ?? t("admin.people.audit.a_site");
    return `${PUBLIC_ACCESS_EVENTS[entry.access] ?? t("admin.people.audit.set_the_public_access_of")} ${site}`;
  }
  if (entry.type === "site_password") {
    return `${SITE_PASSWORD_EVENTS[entry.kind] ?? entry.kind} ${sites.get(entry.siteId) ?? t("admin.people.audit.a_site")}`;
  }
  if (entry.type === "custom_role") return customRoleText(entry, roles);
  if (entry.type === "file") {
    const kb = Math.max(1, Math.round(entry.bytes / 1024));
    return t("admin.people.audit.what_title_kb_kb", {
      what:
        entry.kind === "removed"
          ? t("admin.people.audit.removed_a_file_from")
          : t("admin.people.audit.attached_a_file_to"),
      title: recordName(entry.title),
      kb,
    });
  }
  if (entry.type === "file_hold") return fileHoldText(entry);
  if (entry.type === "track") return trackText(entry);
  if (entry.type === "sign_in_picture") {
    return t(`audit.sign_in_picture.${entry.kind}`, { record: recordName(entry.title) });
  }
  if (entry.type === "page_text") return pageTextText(entry);
  if (entry.type === "page_text_all") {
    return t(entry.all ? "audit.page_text_all.everywhere" : "audit.page_text_all.site", {
      count: entry.files,
      site: entry.site ?? t("audit.page_text_all.gone"),
      stopped: entry.stopped ? "yes" : "no",
    });
  }
  if (entry.type === "hidden_asset") {
    return t(entry.hidden ? "audit.hidden_asset.hidden" : "audit.hidden_asset.shown", {
      record: recordName(entry.title),
    });
  }
  if (entry.type === "two_step_reset") return t("audit.two_step_reset.lost_code_link");
  if (entry.type === "image_adjustment") return imageAdjustmentText(entry);
  if (entry.type === "api_key" || entry.type === "sync_key") {
    const kind = `${entry.type}_${entry.kind === "revoked" ? "revoked" : "made"}`;
    const done =
      entry.name === null
        ? t(`admin.people.audit.key.${kind}`)
        : t(`admin.people.audit.named_key.${kind}`, { name: entry.name });
    return entry.hint === null
      ? done
      : `${done} ${t("admin.people.audit.ending_hint", { hint: entry.hint })}`;
  }
  if (entry.type === "move") {
    return t("admin.people.audit.moved_title_to_what", {
      title: recordName(entry.title),
      what:
        entry.locationName === null
          ? t("admin.people.audit.a_location")
          : `“${entry.locationName}”`,
    });
  }
  if (entry.type === "accession") {
    const number =
      entry.number === null
        ? t("admin.people.audit.an_accession")
        : t("admin.people.audit.accession_number", { number: entry.number });
    return t("admin.people.audit.saved_number_version_version", { version: entry.version, number });
  }
  if (entry.type === "deed_scan") {
    const kb = Math.max(1, Math.round(entry.bytes / 1024));
    const number =
      entry.number === null
        ? t("admin.people.audit.an_accession")
        : t("admin.people.audit.accession_number", { number: entry.number });
    return t("admin.people.audit.what_number_kb_kb", {
      what:
        entry.kind === "removed"
          ? t("admin.people.audit.removed_a_deed_scan_from")
          : t("admin.people.audit.attached_a_deed_scan_to"),
      number,
      kb,
    });
  }
  if (entry.type === "deed") return deedText(entry);
  if (entry.type === "scan") return scanText(entry);
  if (entry.type === "share") {
    const site =
      entry.targetSiteId === null
        ? ""
        : ` ${t("admin.people.audit.with_target_site_id", { targetSiteId: sites.get(entry.targetSiteId) ?? t("admin.people.audit.another_site") })}`;
    const item =
      entry.title !== null
        ? `“${entry.title}”`
        : entry.deleted === true
          ? t("admin.people.audit.a_deleted_record")
          : t("admin.people.audit.a_shared_item");
    return `${SHARE_STEPS[entry.kind] ?? entry.kind} ${item}${site}`;
  }
  if (entry.type === "system" && Object.hasOwn(FILE_EVENTS, entry.kind)) {
    const n = entry.files ?? 0;
    const mb = ((entry.bytes ?? 0) / (1024 * 1024)).toFixed(1);
    return t("admin.people.audit.kind_n_files_mb_mb", {
      kind: FILE_EVENTS[entry.kind] ?? entry.kind,
      n,
      mb,
    });
  }
  if (entry.type === "system" && entry.kind === "second_factors_key_lost") {
    const n = entry.factors ?? 0;
    return t("admin.people.audit.reset_two_step_sign_in_for", { n });
  }
  if (entry.type === "system") {
    // Automatic updates (T-106b, D-208).
    if (entry.kind === "automatic_updates_on")
      return t("admin.people.audit.turned_automatic_updates_on");
    if (entry.kind === "automatic_updates_off")
      return t("admin.people.audit.turned_automatic_updates_off");
    // "Check my setup" (S-418, D-563): who asked and when, never the address.
    if (entry.kind === "setup_test_mail")
      return t("admin.people.audit.sent_a_test_message_from_check");
    // The database owner's sign-in kept on the server (S-599, D-751).
    if (
      entry.kind === "owner_sign_in_saved" ||
      entry.kind === "owner_sign_in_used" ||
      entry.kind === "owner_sign_in_forgotten"
    ) {
      return t(
        entry.kind === "owner_sign_in_forgotten" && entry.actor === "automatic"
          ? "audit.owner_sign_in_forgotten_automatic"
          : `audit.${entry.kind}`,
      );
    }
    // Scheduled backups (T-130, D-284).
    if (entry.kind === "backups_changed")
      return t("admin.people.audit.changed_backups_the_schedule_or_a");
    if (entry.kind === "backup_link_made" || entry.kind === "backup_downloaded") {
      const mb = ((entry.bytes ?? 0) / (1024 * 1024)).toFixed(1);
      return entry.kind === "backup_link_made"
        ? t("admin.people.audit.made_a_download_link_for_a", { mb })
        : t("admin.people.audit.downloaded_a_backup_mb_mb", { mb });
    }
    if (entry.kind === "update_downloaded") {
      return t("admin.people.audit.downloaded_and_checked_oculus_version_which", {
        version: entry.version,
      });
    }
    if (entry.kind === "update_failed") {
      return t("admin.people.audit.an_automatic_update_to_oculus_version", {
        version: entry.version,
      });
    }
    const label = Object.hasOwn(SYSTEM_EVENTS, entry.kind) ? SYSTEM_EVENTS[entry.kind] : undefined;
    const before = entry.fromVersion ?? t("admin.people.audit.a_development_build");
    return t("admin.people.audit.label_version_from_before", {
      label: label ?? entry.kind,
      version: entry.version,
      before,
    });
  }
  if (entry.type === "record") {
    const title = entry.title ?? t("admin.people.audit.a_record");
    const version = t("admin.people.audit.version_version", { version: entry.version });
    const action =
      entry.action === "restore" ? t("admin.people.audit.restored") : ACTIONS[entry.action];
    return `${action ?? entry.action} “${title}” (${version}${entry.deleted ? `, ${t("admin.people.audit.since_deleted")}` : ""})`;
  }
  const subject = entry.subjectName ?? entry.invitedEmail ?? t("admin.people.audit.someone");
  const role =
    entry.role === null
      ? ""
      : `: ${grantText({ role: entry.role, siteId: entry.siteId, scope: entry.scope }, sites, roles)}`;
  const what =
    entry.kind === "provider_account_untied"
      ? t("admin.people.audit.provider_untied")
      : (EVENTS[entry.kind] ?? entry.kind);
  return `${what} ${subject}${role}`;
}

/** A line's own key: each kind's ID, with the step for shares and the version for records and accessions. */
function rowKey(e: AuditEntry): string {
  switch (e.type) {
    case "record":
      return `r${e.recordId}:${String(e.version)}`;
    case "accession":
      return `a${e.accessionId}:${String(e.version)}`;
    case "share":
      return `h${e.shareId}:${e.kind}`;
    case "file_hold":
      return `k${e.holdId}:${e.kind === "asked" ? "a" : "d"}`;
    case "api_key":
    case "sync_key":
      return `${e.type}:${e.eventId}:${e.kind}`;
    default:
      return `${e.type}:${e.eventId}`;
  }
}

/** Why the lines couldn't be read: a record ID that isn't one in its own words, the rest as anywhere. */
function filterProblem(error: Error): string {
  const issues = error instanceof ApiError && error.status === 422 ? error.body.issues : undefined;
  const wrong = Array.isArray(issues)
    ? (issues as { path?: unknown }[]).some((i) => Array.isArray(i.path) && i.path[0] === "record")
    : false;
  return wrong ? t("admin.people.audit.not_a_record_id") : problemText(error);
}

export function Audit() {
  const { me } = useOutletContext<FrameContext>();
  const sites = siteNames(me);
  const people = usePeople();
  const roles = useRoleNames();
  const [draft, setDraft] = useState<Filter>(EMPTY);
  const [filter, setFilter] = useState<Filter>(EMPTY);
  const trail = useInfiniteQuery({
    queryKey: ["audit", filter],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<AuditPage>(query(filter, pageParam)),
    getNextPageParam: (last) => last.next,
  });

  // A changed field by the name its template gives it (S-3710); one no
  // template has now, or read by someone who may not see them, by its key in words.
  const templates = useQuery({
    queryKey: ["audit", "field-names"],
    queryFn: () => api<{ templates: TemplateSummary[] }>("/api/templates"),
    staleTime: 60_000,
    retry: false,
  });
  const labels = new Map(
    (templates.data?.templates ?? []).flatMap((one) =>
      one.template.fields.map((field) => [field.key, field.label] as const),
    ),
  );
  const fieldName = (key: string) => {
    if (Object.hasOwn(RECORD_PARTS, key)) return RECORD_PARTS[key] ?? key;
    const own = key.replace(/^fields\./, "");
    return labels.get(own) ?? fieldLabel(own);
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setFilter(draft);
  }

  const heading = (
    <div>
      <h1 className={frame.pageTitle}>{t("admin.people.audit.audit_trail")}</h1>
      <p className={frame.lead}>{t("admin.people.audit.every_change_to_records_their")}</p>
    </div>
  );
  // Only a refusal leaves the filter out: after any other problem (a record ID
  // that isn't one, a slow answer) it stays, to be put right (S-1960).
  if (trail.data === undefined && refused(trail.error)) {
    return (
      <>
        {heading}
        <Note tone="amber">{t("admin.people.audit.you_don_t_have_a")}</Note>
      </>
    );
  }
  const entries = trail.data?.pages.flatMap((p) => p.entries) ?? [];
  return (
    <>
      {heading}
      <form
        className={`${styles.panel} ${styles.form}`}
        aria-label={t("admin.people.audit.filter_the_audit_trail")}
        onSubmit={submit}
      >
        {people.data === undefined ? null : (
          <div className={styles.label}>
            <label htmlFor="audit-person">{t("admin.people.audit.person")}</label>
            <select
              id="audit-person"
              className={styles.select}
              value={draft.person}
              onChange={(event) => {
                setDraft({ ...draft, person: event.target.value });
              }}
            >
              <option value="">{t("admin.people.audit.anyone")}</option>
              {people.data.people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
        )}
        <Field
          label={t("admin.people.audit.record_id")}
          name="record"
          value={draft.record}
          onChange={(record) => {
            setDraft({ ...draft, record });
          }}
        />
        <div className={styles.label}>
          <label htmlFor="audit-from">{t("admin.people.audit.from")}</label>
          <input
            id="audit-from"
            className={styles.select}
            type="date"
            value={draft.from}
            onChange={(event) => {
              setDraft({ ...draft, from: event.target.value });
            }}
          />
        </div>
        <div className={styles.label}>
          <label htmlFor="audit-to">{t("admin.people.audit.to")}</label>
          <input
            id="audit-to"
            className={styles.select}
            type="date"
            value={draft.to}
            onChange={(event) => {
              setDraft({ ...draft, to: event.target.value });
            }}
          />
        </div>
        <div>
          <Button type="submit" variant="primary">
            {t("admin.people.audit.show")}
          </Button>
        </div>
      </form>
      {trail.error === null ? null : (
        <Note tone="amber" alert>
          {filterProblem(trail.error)}
        </Note>
      )}
      {trail.data === undefined ? (
        trail.error === null ? (
          <p role="status">{t("admin.people.audit.loading")}</p>
        ) : null
      ) : entries.length === 0 ? (
        <p>{t("admin.people.audit.no_changes_match")}</p>
      ) : (
        <div className={styles.scroll}>
          <table className={`${styles.table} ${records.cardTable}`}>
            <caption className={styles.muted}>
              {t("admin.people.audit.changes_newest_first")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.people.audit.when")}</th>
                <th scope="col">{t("admin.people.audit.who")}</th>
                <th scope="col">{t("admin.people.audit.what")}</th>
                <th scope="col">{t("admin.people.audit.details")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={rowKey(e)}>
                  <td>{when(e.at)}</td>
                  <td>
                    {e.actorName ??
                      (e.actor === "command_line"
                        ? t("admin.people.audit.the_server_s_command_line")
                        : e.actor === "timer"
                          ? t("admin.people.audit.oculus_s_daily_clean_up")
                          : e.actor === "lease"
                            ? t("admin.people.audit.oculus_another_database_used_the")
                            : e.actor === "other_organization"
                              ? t("admin.people.audit.someone_at_the_other_organization")
                              : e.actor === "other_site"
                                ? t("admin.people.audit.someone_at_the_other_site")
                                : e.actor === "automatic"
                                  ? t("admin.people.audit.oculus_automatically")
                                  : e.type === "system"
                                    ? t("admin.people.audit.a_former_system_manager")
                                    : e.actor === "system:virus-scan"
                                      ? t("admin.people.audit.oculus_s_virus_scanner")
                                      : e.actor.startsWith("system:")
                                        ? t("admin.people.audit.oculus")
                                        : t(
                                            "admin.people.audit.someone_outside_this_organization",
                                          ))}
                  </td>
                  <td>{what(e, sites, roles)}</td>
                  <td className={styles.muted}>
                    {e.type === "record"
                      ? [
                          e.changedFields.length > 0
                            ? t("admin.people.audit.changed_changed_fields", {
                                changedFields: e.changedFields.map(fieldName).join(", "),
                              })
                            : "",
                          e.reason === null
                            ? ""
                            : t("admin.people.audit.reason_reason", { reason: e.reason }),
                        ]
                          .filter(Boolean)
                          .join(". ")
                      : e.type === "definition" && e.changes.length > 0
                        ? t("admin.people.audit.changed_changes", {
                            changes: e.changes.map(fieldName).join(", "),
                          })
                        : e.type === "scan" && e.reason !== null
                          ? t("admin.people.audit.reason_reason", { reason: e.reason })
                          : e.type === "custom_role"
                            ? `${e.kind === "role_deleted" ? t("admin.people.audit.it_allowed") : t("admin.people.audit.it_allows")}: ${e.permissions.map((p) => PERMISSION_NAMES[p] ?? p).join(", ")}`
                            : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {trail.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            isDisabled={trail.isFetchingNextPage}
            onPress={() => void trail.fetchNextPage()}
          >
            {t("admin.people.audit.show_older_changes")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
