/**
 * Server data for the Authorities screen (T-138a, D-293), through TanStack
 * Query and the fetch wrapper (D-073). Every request names the working site
 * in `X-Oculus-Site` (D-079). Names live only in the Query cache, in
 * memory, never in storage; signing out clears it.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export const AUTHORITY_KINDS = ["agent", "place", "event"] as const;
export type AuthorityKind = (typeof AUTHORITY_KINDS)[number];
export const ATTENTION = ["no_uri", "stale_label", "duplicate", "unused"] as const;
export type Attention = (typeof ATTENTION)[number];

export const KIND_NAMES: Readonly<Record<AuthorityKind, string>> = {
  agent: "People, families and organizations",
  place: "Places",
  event: "Events",
};

export const ATTENTION_LABELS: Readonly<Record<Attention, string>> = {
  no_uri: "No identifier URI",
  stale_label: "Link labels differ",
  duplicate: "Likely duplicate",
  unused: "Not used",
};

/** What each "needs attention" mark means, for the screen's notes. */
export const ATTENTION_HELP: Readonly<Record<Attention, string>> = {
  no_uri:
    "Not tied to an authority file (Library of Congress, VIAF, Wikidata, GNIS and others): add its address in a link field.",
  stale_label:
    "Some records still show an older name for it on their links. Open them to update the label, or keep it if the difference is meant.",
  duplicate:
    "Another record here has the same name in another order or form. Check whether they are the same, and keep one.",
  unused: "No record on this site links to it yet.",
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

export function useAuthorityUses(siteId: string, recordId: string, after: string | undefined) {
  return useQuery({
    queryKey: ["authority-uses", siteId, recordId, after],
    queryFn: () =>
      api<AuthorityUsesReply>(
        `/api/authorities/${encodeURIComponent(recordId)}/uses?limit=50${
          after === undefined ? "" : `&after=${encodeURIComponent(after)}`
        }`,
        { site: siteId },
      ),
  });
}
