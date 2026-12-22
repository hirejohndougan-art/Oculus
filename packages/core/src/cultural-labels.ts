/**
 * Traditional Knowledge (TK) and Biocultural (BC) Labels and Notices from
 * Local Contexts, on records (T-173a; D-502's addendum for T-173). Pure:
 * the service stores them and the public pages and exports show them
 * (T-173b).
 *
 * A **Label** is applied by a community to say how material that comes from
 * it should be seen, used and credited (TK Attribution, TK Seasonal, BC
 * Provenance…). It always names the community that applied it, and may carry
 * the community's own wording and the language of that wording. A
 * **Notice** is placed by the institution while a community has not yet
 * applied its Labels (TK Notice, BC Notice, Attribution Incomplete, Open to
 * Collaboration); it may name a community.
 *
 * Only the Labels' and Notices' names and short codes are kept here, as
 * Local Contexts publishes them; their standard wording and icons are not
 * copied into Oculus (they come from the Local Contexts Hub with a project,
 * T-173c), so a record shows a Label's name, its community and the
 * community's own wording.
 *
 * Labels inform; they don't hide anything. Keeping a record from the public
 * is a cultural protocol's job (T-172).
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

export const CULTURAL_LABEL_FAMILIES = ["tk", "bc", "notice"] as const;
export type CulturalLabelFamily = (typeof CULTURAL_LABEL_FAMILIES)[number];

export interface CulturalLabelKind {
  /** Oculus's stable code, stored with the record. */
  readonly code: string;
  readonly family: CulturalLabelFamily;
  /** The name Local Contexts gives it. */
  readonly name: string;
  /** Local Contexts' short form ("TK A"), empty for a Notice. */
  readonly abbreviation: string;
}

function kind(
  code: string,
  family: CulturalLabelFamily,
  name: string,
  abbreviation = "",
): CulturalLabelKind {
  return Object.freeze({ code, family, name, abbreviation });
}

/** Every Label and Notice a record may carry, in the order they are shown. */
export const CULTURAL_LABEL_KINDS: readonly CulturalLabelKind[] = Object.freeze([
  kind("tk_attribution", "tk", "TK Attribution", "TK A"),
  kind("tk_clan", "tk", "TK Clan", "TK CL"),
  kind("tk_family", "tk", "TK Family", "TK F"),
  kind("tk_multiple_communities", "tk", "TK Multiple Communities", "TK MC"),
  kind("tk_community_voice", "tk", "TK Community Voice", "TK CV"),
  kind("tk_creative", "tk", "TK Creative", "TK CR"),
  kind("tk_verified", "tk", "TK Verified", "TK V"),
  kind("tk_non_verified", "tk", "TK Non-Verified", "TK NV"),
  kind("tk_seasonal", "tk", "TK Seasonal", "TK S"),
  kind("tk_women_general", "tk", "TK Women General", "TK WG"),
  kind("tk_men_general", "tk", "TK Men General", "TK MG"),
  kind("tk_men_restricted", "tk", "TK Men Restricted", "TK MR"),
  kind("tk_women_restricted", "tk", "TK Women Restricted", "TK WR"),
  kind("tk_culturally_sensitive", "tk", "TK Culturally Sensitive", "TK CS"),
  kind("tk_secret_sacred", "tk", "TK Secret / Sacred", "TK SS"),
  kind("tk_open_to_commercialization", "tk", "TK Open to Commercialization", "TK OC"),
  kind("tk_non_commercial", "tk", "TK Non-Commercial", "TK NC"),
  kind("tk_community_use_only", "tk", "TK Community Use Only", "TK CO"),
  kind("tk_outreach", "tk", "TK Outreach", "TK O"),
  kind("tk_open_to_collaboration", "tk", "TK Open to Collaboration", "TK CB"),
  kind("bc_provenance", "bc", "BC Provenance", "BC P"),
  kind("bc_multiple_communities", "bc", "BC Multiple Communities", "BC MC"),
  kind("bc_clan", "bc", "BC Clan", "BC CL"),
  kind("bc_consent_verified", "bc", "BC Consent Verified", "BC CV"),
  kind("bc_consent_non_verified", "bc", "BC Consent Non-Verified", "BC CNV"),
  kind("bc_research_use", "bc", "BC Research Use", "BC R"),
  kind("bc_non_commercial", "bc", "BC Non-Commercial", "BC NC"),
  kind("bc_outreach", "bc", "BC Outreach", "BC O"),
  kind("bc_open_to_collaboration", "bc", "BC Open to Collaboration", "BC CB"),
  kind("bc_open_to_commercialization", "bc", "BC Open to Commercialization", "BC OC"),
  kind("notice_tk", "notice", "Traditional Knowledge Notice"),
  kind("notice_bc", "notice", "Biocultural Notice"),
  kind("notice_attribution_incomplete", "notice", "Attribution Incomplete Notice"),
  kind("notice_open_to_collaboration", "notice", "Open to Collaborate Notice"),
  // Local Contexts' eight Collections Care Notices (S-610; names checked on
  // localcontexts.org/notices/cc-notices/, 2026-12-21).
  kind("notice_cc_authorization", "notice", "Authorization Notice"),
  kind("notice_cc_belonging", "notice", "Belonging Notice"),
  kind("notice_cc_caring", "notice", "Caring Notice"),
  kind("notice_cc_gender_aware", "notice", "Gender Aware Notice"),
  kind("notice_cc_leave_undisturbed", "notice", "Leave Undisturbed Notice"),
  kind("notice_cc_safety", "notice", "Safety Notice"),
  kind("notice_cc_viewing", "notice", "Viewing Notice"),
  kind("notice_cc_withholding", "notice", "Withholding Notice"),
]);

/** The codes, as the latest check on `record_cultural_labels.code` lists them (0623). */
export const CULTURAL_LABEL_CODES: readonly string[] = Object.freeze(
  CULTURAL_LABEL_KINDS.map((k) => k.code),
);

/** The Label or Notice with this code. */
export function culturalLabelKind(code: unknown): CulturalLabelKind | undefined {
  return typeof code === "string" ? CULTURAL_LABEL_KINDS.find((k) => k.code === code) : undefined;
}

/** At most this many Labels and Notices on one record. */
export const MAX_RECORD_LABELS = 20;
/** A community's name: 1 to 200 characters on one line. */
export const MAX_LABEL_COMMUNITY = 200;
/** A community's own wording: at most 3,000 characters. */
export const MAX_LABEL_TEXT = 3_000;
/** A Local Contexts Hub project ID: 1 to 100 letters, digits and hyphens. */
export const MAX_LABEL_PROJECT_ID = 100;

export interface CulturalLabelInput {
  readonly code: string;
  /** The community that applied it; empty only for a Notice that names none. */
  readonly community: string;
  /** The community's own wording; empty for none. */
  readonly text: string;
  /** The language of the wording (a BCP 47 tag), or null. */
  readonly language: string | null;
  /** The Local Contexts Hub project it came from, or null when entered by hand. */
  readonly projectId: string | null;
}

/** A control character (C0, DEL or C1); newlines and tabs allowed where said. */
function hasControl(text: string, allowNewlines: boolean): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (allowNewlines && (ch === "\n" || ch === "\r" || ch === "\t")) continue;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,4}$/u;
const PROJECT_ID = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/u;
const FIELDS = ["code", "community", "text", "language", "projectId"] as const;

function one(value: unknown, at: number, issues: Issue[]): CulturalLabelInput | undefined {
  if (!isPlainObject(value)) {
    issues.push(
      issue([at], "invalid_label", "A Label is { code, community, text, language, projectId }."),
    );
    return undefined;
  }
  const before = issues.length;
  for (const key of Object.keys(value)) {
    if (!(FIELDS as readonly string[]).includes(key)) {
      issues.push(issue([at, key], "unknown_field", `Only ${FIELDS.join(", ")} are given.`));
    }
  }
  const found = culturalLabelKind(value.code);
  if (found === undefined) {
    issues.push(
      issue([at, "code"], "invalid_code", "This is not one of the TK or BC Labels or Notices."),
    );
  }
  const community =
    value.community === undefined || value.community === null
      ? ""
      : typeof value.community === "string"
        ? value.community.trim().normalize("NFC")
        : undefined;
  if (
    community === undefined ||
    Array.from(community).length > MAX_LABEL_COMMUNITY ||
    hasControl(community, false)
  ) {
    issues.push(
      issue(
        [at, "community"],
        "invalid_community",
        `A community's name is at most ${String(MAX_LABEL_COMMUNITY)} characters on one line.`,
      ),
    );
  } else if (community === "" && found !== undefined && found.family !== "notice") {
    issues.push(
      issue(
        [at, "community"],
        "community_required",
        "A Label names the community that applied it.",
      ),
    );
  }
  const text =
    value.text === undefined || value.text === null
      ? ""
      : typeof value.text === "string"
        ? value.text.trim().normalize("NFC")
        : undefined;
  if (text === undefined || Array.from(text).length > MAX_LABEL_TEXT || hasControl(text, true)) {
    issues.push(
      issue(
        [at, "text"],
        "invalid_text",
        `A community's wording is text of at most ${MAX_LABEL_TEXT.toLocaleString("en-US")} characters.`,
      ),
    );
  }
  let language: string | null = null;
  if (value.language !== undefined && value.language !== null && value.language !== "") {
    if (typeof value.language !== "string" || !LANGUAGE_TAG.test(value.language)) {
      issues.push(
        issue(
          [at, "language"],
          "invalid_language",
          "The wording's language is a language tag such as en, es or haw.",
        ),
      );
    } else {
      language = value.language;
    }
  }
  if (language !== null && text === "") {
    issues.push(
      issue([at, "language"], "language_without_text", "A language is given only with wording."),
    );
  }
  let projectId: string | null = null;
  if (value.projectId !== undefined && value.projectId !== null && value.projectId !== "") {
    if (
      typeof value.projectId !== "string" ||
      value.projectId.length > MAX_LABEL_PROJECT_ID ||
      !PROJECT_ID.test(value.projectId)
    ) {
      issues.push(
        issue(
          [at, "projectId"],
          "invalid_project",
          `A Local Contexts project ID is 1 to ${String(MAX_LABEL_PROJECT_ID)} letters, digits and hyphens.`,
        ),
      );
    } else {
      projectId = value.projectId;
    }
  }
  if (issues.length > before || found === undefined) return undefined;
  return Object.freeze({
    code: found.code,
    community: community ?? "",
    text: text ?? "",
    language,
    projectId,
  });
}

/**
 * A record's whole list of Labels and Notices (untrusted), checked and
 * normalized: at most 20, each a known code, a Label naming its community,
 * and the same Label from the same community only once. The order given is
 * kept: it is the order the record shows them in.
 */
export function validateRecordLabels(value: unknown): Validated<readonly CulturalLabelInput[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_labels", "A record's Labels are a list.")],
    };
  }
  if (value.length > MAX_RECORD_LABELS) {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "too_many_labels",
          `A record carries at most ${String(MAX_RECORD_LABELS)} Labels and Notices.`,
        ),
      ],
    };
  }
  const issues: Issue[] = [];
  const out: CulturalLabelInput[] = [];
  const seen = new Set<string>();
  value.forEach((entry: unknown, at) => {
    const label = one(entry, at, issues);
    if (label === undefined) return;
    const key = `${label.code}\u0000${label.community.toLowerCase()}`;
    if (seen.has(key)) {
      issues.push(
        issue([at], "repeated_label", "This Label from this community is on the record already."),
      );
      return;
    }
    seen.add(key);
    out.push(label);
  });
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze(out) };
}

/**
 * A record's Labels and Notices as plain text lines for Dublin Core
 * `rights` (and other exports that carry rights as text): the name, the
 * community, then the community's own wording.
 */
export function culturalLabelRightsLines(
  labels: readonly Pick<CulturalLabelInput, "code" | "community" | "text">[],
): readonly string[] {
  const lines: string[] = [];
  for (const label of labels) {
    const found = culturalLabelKind(label.code);
    if (found === undefined) continue;
    let line = found.name;
    if (label.community !== "") line += ` (${label.community})`;
    if (label.text !== "") line += `: ${label.text.replace(/\s+/gu, " ")}`;
    lines.push(line);
  }
  return Object.freeze(lines);
}
