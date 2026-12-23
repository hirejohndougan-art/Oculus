/**
 * The audit trail (T-048): the organization's change log, newest first,
 * as far as the person may see it (the server filters, D-084), filtered by
 * person, record and dates, a page at a time. System managers also see
 * installs and rollbacks of Oculus itself (T-060a).
 */
import { useState, type SubmitEvent } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { t } from "../i18n";
import { api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import styles from "./People.module.css";
import { grantText, refused, siteNames, usePeople } from "./shared";
import { PERMISSION_NAMES, ROLE_NAMES, when, type AuditEntry, type AuditPage } from "./types";

interface Filter {
  readonly person: string;
  readonly record: string;
  readonly from: string;
  readonly to: string;
}

const EMPTY: Filter = { person: "", record: "", from: "", to: "" };

/** The day after `day` (YYYY-MM-DD): "to" is inclusive on the screen, exclusive on the server. */
function dayAfter(day: string): string {
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(time) ? day : new Date(time + 86_400_000).toISOString().slice(0, 10);
}

function query(filter: Filter, after: string | null): string {
  const params = new URLSearchParams();
  if (filter.person !== "") params.set("person", filter.person);
  if (filter.record.trim() !== "") params.set("record", filter.record.trim().toLowerCase());
  if (filter.from !== "") params.set("from", filter.from);
  if (filter.to !== "") params.set("to", dayAfter(filter.to));
  if (after !== null) params.set("after", after);
  params.set("limit", "50");
  return `/api/audit?${params.toString()}`;
}

const ACTIONS: Readonly<Record<string, string>> = {
  save: "Saved",
  delete: "Deleted",
  submit_for_review: "Sent for review",
  return_to_draft: "Returned to draft",
  publish: "Published",
  withdraw: "Unpublished",
};

const EVENTS: Readonly<Record<string, string>> = {
  invited: "Invited",
  account_disabled: "Disabled the account of",
  account_enabled: "Enabled the account of",
  role_granted: "Gave a role to",
  role_revoked: "Removed a role from",
  second_factor_reset: "Reset two-step sign-in of",
  password_reset_sent: "Sent a password reset link to",
  sessions_ended: "Signed out everywhere:",
  system_manager_made: "Made a system manager:",
};

const SYSTEM_EVENTS: Readonly<Record<string, string>> = {
  update_installed: "Installed Oculus",
  update_rolled_back: "Went back to Oculus",
};

/** A purge step's change (S-052). */
const FILE_EVENTS: Readonly<Record<string, string>> = {
  files_trashed: "Moved removed files to the trash:",
  files_deleted: "Deleted removed files from the trash:",
  files_restored: "Put files back from the trash:",
};

/** What a definition line is about (S-064). */
const SUBJECTS: Readonly<Record<string, string>> = {
  identifier_type: "the identifier type",
  term: "the term",
  site: "the site",
  storage_levels: "the storage levels",
  storage_location: "the storage location",
  dublin_core_mapping: "the Dublin Core mapping of template",
  system_settings: "the System settings",
  theme: "the theme",
  site_theme: "the theme settings of the site",
  container_profile: "the container profile",
  relationship_type: "the relationship type",
  pack: "the pack",
};

const SHARE_STEPS: Readonly<Record<string, string>> = {
  offered: "Offered to share",
  accepted: "Accepted the share of",
  declined: "Declined the share of",
  withdrawn: "Withdrew the share of",
  removed: "Removed the share of",
  deleted: "Ended the share (record deleted) of",
  moved: "Ended the share (record moved) of",
};

/** A site's public access line (T-080f4). */
const PUBLIC_ACCESS_EVENTS: Readonly<Record<string, string>> = {
  open: "Opened to the public:",
  password: "Asked visitors for the password on",
  restricted: "Closed to the public:",
};

/** A site password line (T-019d3): what happened to which site's password. */
const SITE_PASSWORD_EVENTS: Readonly<Record<string, string>> = {
  password_set: "Set the password of",
  password_removed: "Removed the password of",
  unlock_failed: "Typed a wrong password for",
  unlocked: "Entered the password of",
};

function recordName(title: string | null): string {
  return title === null ? "a deleted record" : `“${title}”`;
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
  const file = entry.fileName === null ? "a file" : `“${entry.fileName}”`;
  const record = recordName(entry.title);
  const adding = entry.change !== "remove";
  switch (entry.kind) {
    case "asked":
      return adding
        ? `Added ${file} to ${record}, held for approval`
        : `Asked to remove ${file} from ${record}, held for approval`;
    case "approved":
      return adding
        ? `Approved adding ${file} to ${record}`
        : `Approved removing ${file} from ${record}`;
    case "rejected":
      return adding
        ? `Rejected adding ${file} to ${record}`
        : `Rejected removing ${file} from ${record}: it stays`;
    case "withdrawn":
      return adding
        ? `Took back adding ${file} to ${record}`
        : `Took back removing ${file} from ${record}`;
    case "closed":
      return `Closed the waiting ${adding ? "addition" : "removal"} of ${file}: the record was deleted`;
    default:
      return `Changed the held file ${file} on ${record}`;
  }
}

/**
 * A recording's track change (S-361), or what was asked and decided of one
 * held for approval (S-523).
 */
export function trackText(entry: Extract<AuditEntry, { type: "track" }>): string {
  const kind =
    {
      captions: "captions",
      subtitles: "subtitles",
      descriptions: "descriptions",
      chapters: "chapters",
    }[entry.trackKind] ?? "track";
  const which = `the ${kind} “${entry.label}”${entry.language === "" ? "" : ` (${entry.language})`}`;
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
  const verb = entry.kind === "added" ? "Added" : entry.kind === "replaced" ? "Changed" : "Removed";
  const tail = entry.kind === "removed_with_file" ? ", with its file," : "";
  return `${verb} ${which}${tail} ${entry.kind === "added" ? "to" : "of"} a recording on ${recordName(entry.title)}`;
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
        ? "Installed"
        : "Installed a new version of"
      : entry.action === "created"
        ? entry.subject === "site_theme"
          ? "Set"
          : "Added"
        : "Changed";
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
    return `Asked for every file to be scanned for viruses again (${n.toLocaleString("en-US")} file${n === 1 ? "" : "s"})`;
  }
  const others =
    entry.files > 1
      ? ` and ${String(entry.files - 1)} other${entry.files === 2 ? "" : "s"} with the same contents`
      : "";
  const file =
    entry.fileName !== null
      ? `“${entry.fileName}” on ${recordName(entry.title)}${others}`
      : (entry.deedFiles ?? 0) > 0
        ? "a deed file"
        : (entry.siteLogos ?? 0) > 0
          ? "a site logo"
          : "a file since removed";
  return entry.kind === "released"
    ? `Released ${file} from quarantine, to be scanned again`
    : `Quarantined ${file}: the virus scanner found ${entry.signature ?? "something"}`;
}

/** A custom role made, changed or deleted (T-041g2), in words. */
function customRoleText(entry: Extract<AuditEntry, { type: "custom_role" }>): string {
  const role = `the role “${entry.label}”`;
  if (entry.kind === "role_deleted") {
    if (entry.grants === 0) return `Deleted ${role}, which nobody held`;
    const moved = `${String(entry.grants)} grant${entry.grants === 1 ? "" : "s"} of it`;
    return `Deleted ${role}; moved ${moved} to ${entry.movedTo === null ? "another role" : `the role ${ROLE_NAMES[entry.movedTo] ?? `“${entry.movedTo}”`}`}`;
  }
  const held =
    entry.grants === 0
      ? "nobody held it"
      : `held through ${String(entry.grants)} grant${entry.grants === 1 ? "" : "s"}`;
  return `${entry.kind === "role_created" ? "Made" : "Changed"} ${role} (${held})`;
}

const DEED_NOW: Readonly<Record<string, string>> = {
  missing: "missing",
  sent: "sent to the donor",
  signed: "signed",
  not_needed: "not needed",
};

/** "Marked the deed of gift for accession 2026.014 signed (signed on 2026-03-20; it was sent to the donor)". */
function deedText(entry: Extract<AuditEntry, { type: "deed" }>): string {
  const number = entry.number === null ? "an accession" : `accession ${entry.number}`;
  const to = DEED_NOW[entry.to] ?? entry.to;
  const day = entry.signedOn === null ? null : `signed on ${entry.signedOn}`;
  // The status stayed: only the signing day was corrected or taken off.
  if (entry.from === entry.to) {
    return `Changed the signing day of the deed of gift for ${number} (${day ?? "no day now"})`;
  }
  const was = entry.from === null ? null : `it was ${DEED_NOW[entry.from] ?? entry.from}`;
  const notes = [day, was].filter((n) => n !== null);
  return `Marked the deed of gift for ${number} ${to}${notes.length === 0 ? "" : ` (${notes.join("; ")})`}`;
}

function what(entry: AuditEntry, sites: ReadonlyMap<string, string>): string {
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
  if (entry.type === "personnel") {
    return t(`audit.personnel.${entry.action}`, {
      name: entry.name,
      site: sites.get(entry.siteId) ?? t("audit.a_site"),
    });
  }
  if (entry.type === "site_rights_choices") {
    const site = sites.get(entry.siteId) ?? "a site";
    const n = entry.hiddenCount;
    return `Changed the rights choices of ${site}: ${n === 0 ? "none" : String(n)} hidden`;
  }
  if (entry.type === "site_footer_credit") {
    const site = sites.get(entry.siteId) ?? "a site";
    return `${entry.shown ? "Showed" : "Hid"} “Powered by Oculus” in the footer of ${site}`;
  }
  if (entry.type === "site_languages") {
    return t("audit.site_languages", {
      site: sites.get(entry.siteId) ?? t("audit.a_site"),
      offered: entry.offered.join(", "),
      language: entry.default,
    });
  }
  if (entry.type === "site_advanced_design") {
    const site = sites.get(entry.siteId) ?? "a site";
    return `Turned Advanced design ${entry.enabled ? "on" : "off"} for ${site}`;
  }
  if (entry.type === "site_public_access") {
    const site = sites.get(entry.siteId) ?? "a site";
    return `${PUBLIC_ACCESS_EVENTS[entry.access] ?? "Set the public access of"} ${site}`;
  }
  if (entry.type === "site_password") {
    return `${SITE_PASSWORD_EVENTS[entry.kind] ?? entry.kind} ${sites.get(entry.siteId) ?? "a site"}`;
  }
  if (entry.type === "custom_role") return customRoleText(entry);
  if (entry.type === "file") {
    const kb = Math.max(1, Math.round(entry.bytes / 1024));
    return `${entry.kind === "removed" ? "Removed a file from" : "Attached a file to"} ${recordName(entry.title)} (${String(kb)} KB)`;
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
    const what = entry.type === "sync_key" ? "sync key" : "API key";
    const name = entry.name === null ? `a ${what}` : `the ${what} “${entry.name}”`;
    const hint = entry.hint === null ? "" : ` (ending ${entry.hint})`;
    return `${entry.kind === "revoked" ? "Revoked" : "Made"} ${name}${hint}`;
  }
  if (entry.type === "move") {
    return `Moved ${recordName(entry.title)} to ${entry.locationName === null ? "a location" : `“${entry.locationName}”`}`;
  }
  if (entry.type === "accession") {
    const number = entry.number === null ? "an accession" : `accession ${entry.number}`;
    return `${entry.version === 1 ? "Added" : "Saved"} ${number} (version ${String(entry.version)})`;
  }
  if (entry.type === "deed_scan") {
    const kb = Math.max(1, Math.round(entry.bytes / 1024));
    const number = entry.number === null ? "an accession" : `accession ${entry.number}`;
    return `${entry.kind === "removed" ? "Removed a deed scan from" : "Attached a deed scan to"} ${number} (${String(kb)} KB)`;
  }
  if (entry.type === "deed") return deedText(entry);
  if (entry.type === "scan") return scanText(entry);
  if (entry.type === "share") {
    const site =
      entry.targetSiteId === null ? "" : ` with ${sites.get(entry.targetSiteId) ?? "another site"}`;
    const item =
      entry.title !== null
        ? `“${entry.title}”`
        : entry.deleted === true
          ? "a deleted record"
          : "a shared item";
    return `${SHARE_STEPS[entry.kind] ?? entry.kind} ${item}${site}`;
  }
  if (entry.type === "system" && Object.hasOwn(FILE_EVENTS, entry.kind)) {
    const n = entry.files ?? 0;
    const mb = ((entry.bytes ?? 0) / (1024 * 1024)).toFixed(1);
    return `${FILE_EVENTS[entry.kind] ?? entry.kind} ${String(n)} file${n === 1 ? "" : "s"} (${mb} MB)`;
  }
  if (entry.type === "system" && entry.kind === "second_factors_key_lost") {
    const n = entry.factors ?? 0;
    return `Reset two-step sign-in for everyone after the secret key was lost: ${String(n)} set-up${n === 1 ? "" : "s"} revoked`;
  }
  if (entry.type === "system") {
    // Automatic updates (T-106b, D-208).
    if (entry.kind === "automatic_updates_on") return "Turned automatic updates on";
    if (entry.kind === "automatic_updates_off") return "Turned automatic updates off";
    // "Check my setup" (S-418, D-563): who asked and when, never the address.
    if (entry.kind === "setup_test_mail") return "Sent a test message from Check my setup";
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
      return "Changed backups (the schedule, or a backup asked for)";
    if (entry.kind === "backup_link_made" || entry.kind === "backup_downloaded") {
      const mb = ((entry.bytes ?? 0) / (1024 * 1024)).toFixed(1);
      return entry.kind === "backup_link_made"
        ? `Made a download link for a backup (${mb} MB)`
        : `Downloaded a backup (${mb} MB)`;
    }
    if (entry.kind === "update_downloaded") {
      return `Downloaded and checked Oculus ${entry.version}, which changes the database: it waits for the command on the server`;
    }
    if (entry.kind === "update_failed") {
      return `An automatic update to Oculus ${entry.version} failed`;
    }
    const label = Object.hasOwn(SYSTEM_EVENTS, entry.kind) ? SYSTEM_EVENTS[entry.kind] : undefined;
    const before = entry.fromVersion ?? "a development build";
    return `${label ?? entry.kind} ${entry.version} (from ${before})`;
  }
  if (entry.type === "record") {
    const title = entry.title ?? "a record";
    const version = `version ${String(entry.version)}`;
    const action =
      entry.action === "restore" ? t("admin.people.audit.restored") : ACTIONS[entry.action];
    return `${action ?? entry.action} “${title}” (${version}${entry.deleted ? ", since deleted" : ""})`;
  }
  const subject = entry.subjectName ?? entry.invitedEmail ?? "someone";
  const role =
    entry.role === null
      ? ""
      : `: ${grantText({ role: entry.role, siteId: entry.siteId, scope: entry.scope }, sites)}`;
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

export function Audit() {
  const { me } = useOutletContext<FrameContext>();
  const sites = siteNames(me);
  const people = usePeople();
  const [draft, setDraft] = useState<Filter>(EMPTY);
  const [filter, setFilter] = useState<Filter>(EMPTY);
  const trail = useInfiniteQuery({
    queryKey: ["audit", filter],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<AuditPage>(query(filter, pageParam)),
    getNextPageParam: (last) => last.next,
  });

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
  if (trail.error !== null && trail.data === undefined) {
    return (
      <>
        {heading}
        <Note tone="amber">
          {refused(trail.error)
            ? t("admin.people.audit.you_don_t_have_a")
            : problemText(trail.error)}
        </Note>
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
      {trail.error === null ? null : <Note tone="amber">{problemText(trail.error)}</Note>}
      {trail.data === undefined ? (
        <p role="status">{t("admin.people.audit.loading")}</p>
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
                  <td>{what(e, sites)}</td>
                  <td className={styles.muted}>
                    {e.type === "record"
                      ? [
                          e.changedFields.length > 0
                            ? `Changed: ${e.changedFields.join(", ")}`
                            : "",
                          e.reason === null ? "" : `Reason: ${e.reason}`,
                        ]
                          .filter(Boolean)
                          .join(". ")
                      : e.type === "definition" && e.changes.length > 0
                        ? `Changed: ${e.changes.join(", ")}`
                        : e.type === "scan" && e.reason !== null
                          ? `Reason: ${e.reason}`
                          : e.type === "custom_role"
                            ? `${e.kind === "role_deleted" ? "It allowed" : "It allows"}: ${e.permissions.map((p) => PERMISSION_NAMES[p] ?? p).join(", ")}`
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
