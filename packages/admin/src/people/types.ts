/** The shapes the people, roles and audit routes answer with (T-048, D-084). */

import { t } from "../i18n";
export interface Grant {
  readonly id: string;
  readonly role: string;
  readonly siteId: string | null;
  readonly scope: string | null;
  readonly grantedAt: string;
}

export interface Rights {
  readonly systemManager: boolean;
  readonly manageSites: readonly string[];
  readonly manageAccounts: boolean;
  /** Sites the person may invite someone new to (S-3330). */
  readonly inviteSites?: readonly string[];
}

/** Whether the person may invite anyone. */
export const mayInvite = (rights: Rights): boolean =>
  rights.manageAccounts || (rights.inviteSites?.length ?? 0) > 0;

/** An invitation nobody has answered yet (S-3330). */
export interface WaitingInvitation {
  readonly invitationId: string;
  readonly email: string;
  readonly grant: Pick<Grant, "role" | "siteId" | "scope"> | null;
  readonly invitedBy: string;
  readonly expiresAt: string;
}

/** `nameOnly`: a member with no role, as a site manager sees them (T-064): no email, state or sign-in. */
export interface PersonSummary {
  readonly userId: string;
  readonly displayName: string;
  readonly email?: string;
  readonly disabled?: boolean;
  readonly systemAdmin?: boolean;
  readonly lastSignInAt?: string | null;
  readonly roles: readonly Grant[];
  readonly nameOnly?: true;
}

export interface PeopleList {
  readonly people: readonly PersonSummary[];
  readonly truncated: boolean;
  readonly rights: Rights;
}

export interface SessionRow {
  readonly sessionId: string;
  readonly organizationId: string | null;
  readonly stage: "second_step" | "full";
  readonly signedInAt: string;
  readonly lastSeenAt: string;
  readonly label: string | null;
}

export interface PersonDetail {
  readonly person: PersonSummary & { readonly addedAt?: string };
  readonly rights: Rights;
  readonly sessions?: readonly SessionRow[];
  readonly secondStep?: {
    readonly inUse: boolean;
    /** T-104c: how; absent from older servers. */
    readonly method?: "authenticator" | "email" | null;
    readonly enrolledAt: string | null;
    readonly recentAlerts: number;
    readonly lastAlertAt: string | null;
    /** The newest alerts (D-085): when, how many wrong codes, what became of the email. */
    readonly alerts?: readonly {
      readonly at: string;
      readonly failures: number;
      readonly notice: "emailed" | "covered" | "pending";
    }[];
  };
}

export interface RoleEntry {
  readonly role: string;
  readonly label: string;
  readonly permissions: readonly string[];
  readonly grantable: boolean;
}

export type AuditEntry =
  | {
      readonly type: "record";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly recordId: string;
      readonly version: number;
      readonly action: string;
      readonly title: string | null;
      readonly kind: string | null;
      readonly changedFields: readonly string[];
      readonly reason: string | null;
      readonly deleted: boolean;
    }
  | {
      readonly type: "people";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly subjectId: string | null;
      readonly subjectName: string | null;
      readonly role: string | null;
      readonly siteId: string | null;
      readonly scope: string | null;
      readonly invitedEmail: string | null;
    }
  | {
      /** A change to the server itself (T-060a): system managers only. */
      readonly type: "system";
      readonly at: string;
      /** `user:<id>`, `command_line` for a command on the server, or `timer` for the daily purge. */
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly version: string;
      readonly fromVersion: string | null;
      /** A purge step's files and bytes (S-052); absent or null for an update. */
      readonly files?: number | null;
      readonly bytes?: number | null;
      /** A lost-key reset's revoked two-step set-ups (S-034g); absent or null otherwise. */
      readonly factors?: number | null;
    }
  | {
      /** A definition made or changed (S-064): a type, term, site, storage, mapping or settings. */
      readonly type: "definition";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly subject: string;
      readonly key: string | null;
      readonly action: string;
      readonly name: string | null;
      readonly changes: readonly string[];
    }
  | {
      readonly type: "file";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly fileId: string;
      readonly bytes: number;
    }
  | {
      /**
       * A held change of a published asset's file (S-112): asked, then
       * approved, rejected, withdrawn, or closed when the asset was deleted
       * (actor `automatic`).
       */
      readonly type: "file_hold";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly holdId: string;
      readonly kind: string;
      readonly change: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly deleted: boolean;
      readonly fileId: string;
      readonly fileName: string | null;
      readonly reason: string | null;
    }
  | {
      /** A recording's caption, subtitle, description or chapter track changed (S-361). */
      readonly type: "track";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind:
        | "added"
        | "replaced"
        | "removed"
        | "removed_with_file"
        // Held for approval on a public recording, and what was decided (S-523).
        | "asked_add"
        | "asked_replace"
        | "asked_remove"
        | "approved"
        | "rejected"
        | "withdrawn"
        | "closed";
      readonly recordId: string;
      readonly title: string | null;
      readonly fileId: string;
      readonly trackId: string;
      readonly trackKind: string;
      readonly language: string;
      readonly label: string;
    }
  | {
      /** A sign-in picture chosen, its credit changed or taken away (S-420): system managers only. */
      readonly type: "sign_in_picture";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "chosen" | "credit_changed" | "removed";
      readonly recordId: string;
      readonly title: string | null;
    }
  | {
      /** The text of every file not read yet asked for (S-619), of a site or of all of them. */
      readonly type: "page_text_all";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      /** The site's name now; null for every site (`all`), or one that is gone. */
      readonly site: string | null;
      readonly all: boolean;
      readonly files: number;
      /** Whether files whose reading had stopped were asked for too. */
      readonly stopped: boolean;
    }
  | {
      /** A page's text added, changed, published, taken off or removed (S-394). */
      readonly type: "page_text";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind:
        "added" | "replaced" | "published" | "unpublished" | "removed" | "removed_with_file";
      readonly recordId: string;
      readonly title: string | null;
      readonly fileId: string;
      readonly page: number;
      readonly source: "machine" | "person";
      readonly public: boolean;
      readonly length: number;
    }
  | {
      /** A digital asset's files hidden from the public or shown again (T-132b). */
      readonly type: "hidden_asset";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly hidden: boolean;
      readonly recordId: string;
      readonly title: string | null;
    }
  | {
      /** Two-step sign-in reset by the person's own emailed link (S-422): system managers only. */
      readonly type: "two_step_reset";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "lost_code_link";
    }
  | {
      /** A picture's adjustments set or reset (S-437b5, D-430). */
      readonly type: "image_adjustment";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly reset: boolean;
      readonly recordId: string;
      readonly title: string | null;
      readonly fileId: string;
      /** The recipe set (as the server checked it); null for a reset or one it couldn't read. */
      readonly adjust: {
        readonly turns: number;
        readonly flip: boolean;
        readonly crop?: unknown;
        readonly brightness: number;
        readonly contrast: number;
        readonly levels?: unknown;
        readonly invert: boolean;
        readonly greyscale: boolean;
      } | null;
    }
  | {
      /** A read-only API key made or revoked (S-356): system managers only. */
      readonly type: "api_key";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "made" | "revoked";
      readonly name: string | null;
      readonly hint: string | null;
    }
  | {
      /** A sync key made or revoked (S-360): system managers only. */
      readonly type: "sync_key";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "made" | "revoked";
      readonly name: string | null;
      readonly hint: string | null;
    }
  | {
      readonly type: "move";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly locationId: string;
      readonly locationName: string | null;
    }
  | {
      readonly type: "accession";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly accessionId: string;
      readonly version: number;
      readonly number: string | null;
    }
  | {
      /** A deed scan attached to an accession or removed from it (S-095b1). */
      readonly type: "deed_scan";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "attached" | "removed";
      readonly accessionId: string;
      readonly number: string | null;
      readonly fileId: string;
      readonly bytes: number;
    }
  | {
      /** A deed of gift's status or signing day changed (S-095b2). */
      readonly type: "deed";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly accessionId: string;
      readonly version: number;
      readonly number: string | null;
      readonly from: string | null;
      readonly to: string;
      readonly signedOn: string | null;
    }
  | {
      readonly type: "share";
      readonly at: string;
      /** `user:<id>`, `automatic` when the record's deletion or move ended it, `other_organization`, or `other_site`. */
      readonly actor: string;
      readonly actorName: string | null;
      readonly shareId: string;
      readonly kind: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly deleted?: boolean;
      readonly targetSiteId: string | null;
    }
  | {
      /** A virus scan event (S-072): system managers only. */
      readonly type: "scan";
      readonly at: string;
      /** `user:<id>`, or `system:virus-scan` for the scanner's verdicts. */
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly sha256: string | null;
      readonly signature: string | null;
      readonly reason: string | null;
      readonly queued: number | null;
      readonly fileName: string | null;
      readonly recordId: string | null;
      readonly title: string | null;
      readonly files: number;
      /** Deed scans and site logos holding the content (counted, never named). */
      readonly deedFiles?: number;
      readonly siteLogos?: number;
    }
  | {
      /** A site's password set or removed, a wrong one typed, or the site unlocked (T-019d3). */
      readonly type: "site_password";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * A visitor group or cultural protocol made, changed or removed, or a
       * record put under a protocol or taken off (T-172f): the name at the
       * time; the record's title now (null once deleted).
       */
      readonly type: "cultural_protocol";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
        | "group_made"
        | "group_changed"
        | "group_removed"
        | "protocol_made"
        | "protocol_changed"
        | "protocol_removed"
        | "record_set"
        | "record_cleared"
        | "sign_in_on"
        | "sign_in_off"
        | "member_added"
        | "member_removed"
        | "steward_made"
        | "steward_ended"
        | "provider_saved"
        | "provider_removed"
        | "provider_on"
        | "provider_off";
      readonly name: string;
      readonly siteId: string | null;
      readonly recordId: string | null;
      readonly title: string | null;
    }
  | {
      /**
       * A record's TK and BC Labels set (S-509): how many it carries after
       * the change (0 when every one was taken off); its title now (null once
       * deleted).
       */
      readonly type: "record_labels";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly count: number;
    }
  | {
      /**
       * A community record beside a record, or an invitation to write one,
       * made, changed, reviewed or removed (T-174, D-661; 0665's log),
       * with who it is credited to and the record's title now (null once
       * deleted). Never its words. Scoped as record events are.
       */
      readonly type: "community_record";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
        | "made"
        | "received"
        | "changed"
        | "submitted"
        | "published"
        | "returned"
        | "withdrawn"
        | "protocol_set"
        | "protocol_cleared"
        | "removed"
        | "restored"
        | "invited"
        | "invitation_withdrawn";
      readonly credit: string;
      readonly recordId: string;
      readonly title: string | null;
    }
  | {
      /** Someone's profile for the people they work with changed (S-3170). */
      readonly type: "staff_profile";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action: "changed" | "renamed" | "photo" | "photo_removed";
      readonly name: string;
      readonly formerName: string;
    }
  | {
      /**
       * A site's public people changed (T-201, D-730; 0824's log): someone
       * marked, changed, shown, hidden or unmarked, by the name their
       * profile had then, or the site's groups or order changed.
       */
      readonly type: "personnel";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
        "marked" | "changed" | "listed" | "unlisted" | "unmarked" | "groups" | "order";
      readonly name: string;
      readonly siteId: string;
    }
  | {
      /** A site's rights choices changed (T-112): how many it now hides. */
      readonly type: "site_rights_choices";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly hiddenCount: number;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /** A site's Advanced design turned on or off (T-131f, D-247). */
      readonly type: "site_advanced_design";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly enabled: boolean;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /** "Powered by Oculus" turned on or off in a site's footer (T-108). */
      readonly type: "site_footer_credit";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly shown: boolean;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /** A site's languages changed (T-139a4b): those it offers and its default. */
      readonly type: "site_languages";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly offered: readonly string[];
      readonly default: string;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /** A site's public access set (T-080f4): open, password or restricted. */
      readonly type: "site_public_access";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly access: string;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /** One of the organization's own roles made, changed or deleted (T-041g2). */
      readonly type: "custom_role";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: string;
      readonly roleKey: string;
      readonly label: string;
      readonly permissions: readonly string[];
      readonly grants: number;
      readonly movedTo: string | null;
    };

export interface AuditPage {
  readonly entries: readonly AuditEntry[];
  readonly next: string | null;
}

export const ROLE_NAMES: Readonly<Record<string, string>> = {
  get site_manager() {
    return t("admin.people.types.site_manager");
  },
  get cataloger() {
    return t("admin.people.types.cataloger");
  },
  get reviewer() {
    return t("admin.people.types.reviewer");
  },
  get read_only() {
    return t("admin.people.types.read_only");
  },
  get scanner() {
    return t("admin.people.types.scanner");
  },
  get donor_relations() {
    return t("admin.people.types.donor_relations");
  },
};

export const PERMISSION_NAMES: Readonly<Record<string, string>> = {
  get "records.view"() {
    return t("admin.people.types.see_records");
  },
  get "records.create"() {
    return t("admin.people.types.add_records");
  },
  get "records.edit"() {
    return t("admin.people.types.edit_records");
  },
  get "records.delete"() {
    return t("admin.people.types.delete_records");
  },
  get "records.history"() {
    return t("admin.people.types.see_old_versions");
  },
  get "records.publish"() {
    return t("admin.people.types.publish");
  },
  get "media.attach"() {
    return t("admin.people.types.attach_scans");
  },
  get "donors.view"() {
    return t("admin.people.types.see_donor_details");
  },
  get "donors.edit"() {
    return t("admin.people.types.edit_donor_details");
  },
  get "finances.view"() {
    return t("admin.people.types.see_amounts_of_money_dues_gifts");
  },
  get "finances.edit"() {
    return t("admin.people.types.record_amounts_of_money");
  },
  get "researchers.view"() {
    return t("admin.people.types.see_reading_room_researchers");
  },
  get "researchers.edit"() {
    return t("admin.people.types.register_researchers_and_their_visits");
  },
  get "nagpra.view"() {
    return t("admin.people.types.see_the_nagpra_mark_and_marked");
  },
  get "nagpra.edit"() {
    return t("admin.people.types.mark_records_as_possibly_nagpra_related");
  },
  get "site.settings"() {
    return t("admin.people.types.site_settings");
  },
  get "site.people"() {
    return t("admin.people.types.manage_the_site_s_people");
  },
};

/** A time as the reader's locale shows it. */
export function when(iso: string | null): string {
  if (iso === null) return t("admin.people.types.never");
  const time = new Date(iso);
  return Number.isNaN(time.getTime())
    ? iso
    : time.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
