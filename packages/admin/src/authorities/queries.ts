/**
 * Server data for the Authorities screen (T-138a, D-293), through TanStack
 * Query and the fetch wrapper (D-073). Every request names the working site
 * in `X-Oculus-Site` (D-079). Names live only in the Query cache, in
 * memory, never in storage; signing out clears it.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";

export const AUTHORITY_KINDS = ["agent", "place", "event"] as const;
export type AuthorityKind = (typeof AUTHORITY_KINDS)[number];
export const ATTENTION = ["no_uri", "stale_label", "duplicate", "unused"] as const;
export type Attention = (typeof ATTENTION)[number];

export const KIND_NAMES: Readonly<Record<AuthorityKind, string>> = {
  get agent() {
    return t("admin.authorities.queries.people_families_and_organizations");
  },
  get place() {
    return t("admin.authorities.queries.places");
  },
  get event() {
    return t("admin.authorities.queries.events");
  },
};

export const ATTENTION_LABELS: Readonly<Record<Attention, string>> = {
  get no_uri() {
    return t("admin.authorities.queries.no_identifier_uri");
  },
  get stale_label() {
    return t("admin.authorities.queries.link_labels_differ");
  },
  get duplicate() {
    return t("admin.authorities.queries.likely_duplicate");
  },
  get unused() {
    return t("admin.authorities.queries.not_used");
  },
};

/** What each "needs attention" mark means, for the screen's notes. */
export const ATTENTION_HELP: Readonly<Record<Attention, string>> = {
  get no_uri() {
    return t("admin.authorities.queries.not_tied_to_an_authority_file");
  },
  get stale_label() {
    return t("admin.authorities.queries.some_records_still_show_an_older");
  },
  get duplicate() {
    return t("admin.authorities.queries.another_record_here_has_the_same");
  },
  get unused() {
    return t("admin.authorities.queries.no_record_on_this_site_links");
  },
};

export interface ListedAuthority {
  readonly recordId: string;
  readonly kind: AuthorityKind;
  readonly title: string;
  readonly agentType: string | null;
  readonly siteId: string | null;
  readonly state: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly linkedRecords: number;
  readonly staleLabels: number;
  readonly hasUri: boolean;
  readonly attention: readonly Attention[];
}

export interface AuthorityListReply {
  readonly kind: AuthorityKind;
  readonly counts: Readonly<Record<AuthorityKind, number>>;
  readonly attentionCounts: Readonly<Record<Attention, number>>;
  readonly authorities: readonly ListedAuthority[];
  readonly next: string | null;
  readonly truncated: boolean;
}

export interface LinkingRecord {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
  readonly siteId: string | null;
  readonly state: string;
  readonly fields: readonly string[];
  readonly labels: readonly string[];
  /** The relationship types its links name (T-155b3a); left out by older servers. */
  readonly relations?: readonly string[];
}

/** One relationship of an agent, named from its side (T-138c2, D-297). */
export interface AuthorityRelation {
  readonly field: string;
  readonly label: string;
  readonly otherId: string;
  readonly otherTitle: string;
  readonly recordedOn: "own" | "other";
  /** Its kind of agent and its dates, for its small card (S-2870); left out by older servers. */
  readonly otherType?: string;
  readonly otherDates?: string;
}

export interface AuthorityUsesReply {
  readonly authority: ListedAuthority;
  /** Agents only: relationships to other agents on the sites seen here. */
  readonly relations?: {
    readonly list: readonly AuthorityRelation[];
    readonly truncated: boolean;
  };
  readonly records: readonly LinkingRecord[];
  readonly next: string | null;
}

export interface AuthorityParams {
  readonly kind: AuthorityKind;
  readonly attention: Attention | "";
  readonly q: string;
  readonly after: string | undefined;
}

/** The list's request: only what is set, in the query string (never in the page's address). */
export function authoritiesUrl(params: AuthorityParams): string {
  const query = new URLSearchParams();
  query.set("kind", params.kind);
  if (params.attention !== "") query.set("attention", params.attention);
  const q = params.q.trim();
  if (q !== "") query.set("q", q);
  if (params.after !== undefined) query.set("after", params.after);
  query.set("limit", "50");
  return `/api/authorities?${query.toString()}`;
}

export function useAuthorities(siteId: string, params: AuthorityParams) {
  return useQuery({
    queryKey: ["authorities", siteId, params],
    queryFn: () => api<AuthorityListReply>(authoritiesUrl(params), { site: siteId }),
  });
}

export function useAuthorityUses(
  siteId: string,
  recordId: string,
  after: string | undefined,
  /** Off on the page of a record nothing links to by name (T-204i). */
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: ["authority-uses", siteId, recordId, after],
    queryFn: () =>
      api<AuthorityUsesReply>(
        `/api/authorities/${encodeURIComponent(recordId)}/uses?limit=50${
          after === undefined ? "" : `&after=${encodeURIComponent(after)}`
        }`,
        { site: siteId },
      ),
    // Another page of the same one's records: the card stays while it comes.
    placeholderData: (before) => (before?.authority.recordId === recordId ? before : undefined),
  });
}
