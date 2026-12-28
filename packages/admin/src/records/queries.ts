/**
 * Server data for the item screens (T-046), through TanStack Query and the
 * fetch wrapper (D-073). Every request names the working site in
 * `X-Oculus-Site` (D-079). Record content lives only in the Query cache, in
 * memory, never in storage; signing out clears it.
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { useMe } from "../frame/useMe";
import type {
  ListedRecord,
  QueueEntry,
  ReadRecordReply,
  RecordTypeSummary,
  SiteAbilities,
  TemplateSummary,
  VersionSummary,
} from "./model";

export const recordKey = (recordId: string) => ["record", recordId] as const;
export const versionsKey = (recordId: string) => ["record", recordId, "versions"] as const;
/** A digital asset's files (FilesPanel's list, shared with the record editor's tabs, S-624). */
export const filesKey = (recordId: string) => ["record", recordId, "files"] as const;

/** A record's volunteer transcription (TranscriptionPanel's, shared with the editor's tabs, S-624). */
export const transcriptionKey = (recordId: string) =>
  ["record", recordId, "transcription"] as const;

/** The files whose pages have text (T-117d): page images (not SVG) and PDFs. */
export function hasPages(mediaType: string): boolean {
  return (
    (mediaType.startsWith("image/") && mediaType !== "image/svg+xml") ||
    mediaType === "application/pdf"
  );
}

export function useSiteAbilities(siteId: string | undefined) {
  return useQuery({
    queryKey: ["site", siteId, "abilities"],
    queryFn: () => api<SiteAbilities>("/api/working-site", { site: siteId ?? "" }),
    enabled: siteId !== undefined,
  });
}

/**
 * The organization's templates and record types: keyed by the organization
 * the session works in, so another organization's never answer after a
 * switch (D-019).
 */
export function useTemplates(siteId: string) {
  const organizationId = useMe().data?.organizationId;
  return useQuery({
    queryKey: ["templates", organizationId],
    queryFn: async () =>
      (await api<{ templates: TemplateSummary[] }>("/api/templates", { site: siteId })).templates,
    staleTime: 60_000,
    enabled: organizationId !== undefined,
  });
}

/** A template's stored Dublin Core mapping as the server sends it (T-050b, D-096). */
export interface StoredMappingReply {
  readonly version: number;
  readonly mapping: unknown;
}

/**
 * A template's stored Dublin Core mapping (T-050e, D-096), for the record
 * editor's note: a published record isn't shown on any public site when
 * its template has no mapping, or one that no longer fits it. Keyed by
 * organization, like the templates; the mapping and template screens
 * refresh it.
 */
export function useDublinCoreMapping(siteId: string, templateKey: string | undefined) {
  const organizationId = useMe().data?.organizationId;
  return useQuery({
    queryKey: ["dublin-core-status", organizationId, templateKey],
    queryFn: () =>
      api<StoredMappingReply>(`/api/templates/${templateKey ?? ""}/dublin-core`, { site: siteId }),
    staleTime: 60_000,
    enabled:
      organizationId !== undefined &&
      templateKey !== undefined &&
      /^[a-z][a-z0-9_-]{0,63}$/.test(templateKey),
  });
}

/**
 * Whether public output can use the mapping with this template: one is
 * stored, and every entry names a public field of the template (D-096:
 * public output refuses a mapping that no longer fits, such as a mapped
 * field since made staff only). The server's own check is the one that
 * counts; this only decides whether the editor warns.
 */
export function mappingFits(
  reply: StoredMappingReply,
  template: { readonly fields: readonly { readonly key: string; readonly visibility: string }[] },
): boolean {
  if (reply.version <= 0) return false;
  const mapping = reply.mapping;
  if (typeof mapping !== "object" || mapping === null) return false;
  const entries = (mapping as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return false;
  const publicKeys = new Set(
    template.fields.filter((f) => f.visibility === "public").map((f) => f.key),
  );
  return (entries as unknown[]).every(
    (e) =>
      typeof e === "object" &&
      e !== null &&
      typeof (e as { field?: unknown }).field === "string" &&
      publicKeys.has((e as { field: string }).field),
  );
}

export function useRecordTypes(siteId: string) {
  const organizationId = useMe().data?.organizationId;
  return useQuery({
    queryKey: ["record-types", organizationId],
    queryFn: async () =>
      (await api<{ recordTypes: RecordTypeSummary[] }>("/api/record-types", { site: siteId }))
        .recordTypes,
    staleTime: 60_000,
    enabled: organizationId !== undefined,
  });
}

export function useRecord(siteId: string, recordId: string) {
  return useQuery({
    queryKey: recordKey(recordId),
    queryFn: () =>
      api<ReadRecordReply>(`/api/records/${encodeURIComponent(recordId)}`, { site: siteId }),
    // The editor starts a fresh form for each version it is given: a
    // refetch on reconnect must not replace the form under typed edits. The
    // record is read again only after the person's own save, move, restore
    // or reload.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}

export interface ListParams {
  readonly q: string;
  readonly state: string;
  readonly type: string;
  readonly sort: "updated" | "title";
  readonly after: string | undefined;
}

/** The list's request: only what is set, in the query string (never in the page's address). */
export function listUrl(params: ListParams): string {
  const query = new URLSearchParams();
  const q = params.q.trim();
  if (q !== "") query.set("q", q);
  if (params.state !== "") query.set("state", params.state);
  if (params.type !== "") query.set("type", params.type);
  if (q === "" && params.sort !== "updated") query.set("sort", params.sort);
  if (params.after !== undefined) query.set("after", params.after);
  query.set("limit", "25");
  return `/api/records?${query.toString()}`;
}

export function useItems(siteId: string, params: ListParams, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["items", siteId, params],
    queryFn: () =>
      api<{ records: ListedRecord[]; next: string | null }>(listUrl(params), { site: siteId }),
  });
}

export function useReviewQueue(siteId: string, after: string | undefined) {
  return useQuery({
    queryKey: ["review-queue", siteId, after],
    queryFn: () =>
      api<{ records: QueueEntry[]; next: string | null }>(
        `/api/review-queue?limit=25${after === undefined ? "" : `&after=${encodeURIComponent(after)}`}`,
        { site: siteId },
      ),
  });
}

/** How many versions one page of the history holds. */
const VERSIONS_PAGE = 100;

/**
 * A record's versions, the newest page first (S-1684): the server lists them
 * oldest first, so each page asks for the hundred up to a version, and
 * `fetchNextPage` for the hundred before those.
 */
export function useVersions(siteId: string, recordId: string, currentVersion: number) {
  return useInfiniteQuery({
    queryKey: [...versionsKey(recordId), currentVersion],
    queryFn: async ({ pageParam: newest }) => {
      const after = Math.max(0, newest - VERSIONS_PAGE);
      const reply = await api<{ versions: VersionSummary[] }>(
        `/api/records/${encodeURIComponent(recordId)}/versions?limit=${String(VERSIONS_PAGE)}${
          after === 0 ? "" : `&after=${String(after)}`
        }`,
        { site: siteId },
      );
      return { versions: reply.versions.filter((v) => v.version <= newest), before: after };
    },
    initialPageParam: currentVersion,
    getNextPageParam: (last) => (last.before === 0 ? undefined : last.before),
  });
}

/** A proposed change of a published record (T-035b, D-140), as the API lists it. */
export interface Proposal {
  readonly id: string;
  readonly recordId: string;
  readonly recordTitle: string | null;
  readonly siteId: string | null;
  readonly baseVersion: number;
  readonly reason: string | null;
  /** Who proposed it (a user ID): that person may withdraw it (S-098b). */
  readonly proposedBy?: string;
  readonly proposedAt: string;
  readonly state: string;
}

export const proposalsKey = ["proposals"] as const;

/**
 * The changes waiting for approval that the person may see (T-049), oldest
 * first, a page at a time (S-098b; S-086's paging): `next` names the page
 * after, and `fetchNextPage` reads it. Reading the list again reads every
 * page already shown.
 */
export function useProposals(siteId: string) {
  return useInfiniteQuery({
    queryKey: proposalsKey,
    queryFn: ({ pageParam }) =>
      api<{ changes: Proposal[]; next?: string | null }>(
        `/api/proposals${pageParam === "" ? "" : `?after=${encodeURIComponent(pageParam)}`}`,
        { site: siteId },
      ),
    initialPageParam: "",
    getNextPageParam: (last) =>
      typeof last.next === "string" && last.next !== "" ? last.next : undefined,
  });
}

/** Withdraws one's own waiting change (the server checks it is the proposer's). */
export function withdrawProposal(siteId: string, changeId: string) {
  return api<{ change: Proposal }>(`/api/proposals/${encodeURIComponent(changeId)}/withdraw`, {
    site: siteId,
    method: "POST",
  });
}

/**
 * Proposes an edit of a published record for review (T-035b2, D-140): the
 * record as `PUT /api/records/:id` takes it, from the version it started at.
 */
export function proposeChange(
  siteId: string,
  recordId: string,
  record: unknown,
  version: number,
  reason: string,
) {
  const trimmed = reason.trim();
  return api<{ change: Proposal }>(`/api/records/${encodeURIComponent(recordId)}/proposals`, {
    site: siteId,
    method: "POST",
    body: trimmed === "" ? { record } : { record, reason: trimmed },
    ifMatch: version,
  });
}

/** One waiting change with the draft it proposes (`GET /api/proposals/:changeId`). */
export interface ProposalDetail extends Proposal {
  readonly request: {
    readonly draft: unknown;
    readonly options: Readonly<Record<string, unknown>>;
  };
}

/**
 * A waiting change's draft beside its record as it is now (S-098a), read
 * when the reviewer asks to see what it changes, and again each time they
 * ask: never from the editor's kept copy, which may be older.
 */
export function useProposalComparison(siteId: string, change: Proposal) {
  return useQuery({
    queryKey: ["proposal-comparison", change.id],
    queryFn: async () => {
      const [detail, now] = await Promise.all([
        api<{ change: ProposalDetail }>(`/api/proposals/${encodeURIComponent(change.id)}`, {
          site: siteId,
        }),
        api<ReadRecordReply>(`/api/records/${encodeURIComponent(change.recordId)}`, {
          site: siteId,
        }),
      ]);
      return { change: detail.change, now };
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/** Approves or rejects one change (the server checks the publish permission). */
export function decideProposal(
  siteId: string,
  changeId: string,
  decision: "approve" | "reject",
  reason: string,
) {
  const trimmed = reason.trim();
  return api<{ change: Proposal }>(`/api/proposals/${encodeURIComponent(changeId)}/${decision}`, {
    site: siteId,
    method: "POST",
    body: trimmed === "" ? {} : { reason: trimmed },
  });
}

/** A file change waiting for approval (S-082, D-181), as the API lists it. */
export interface WaitingFile {
  readonly id: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly siteId: string | null;
  /** `attach`: not on the public site yet; `remove`: still there until approved. */
  readonly change: "attach" | "remove";
  readonly proposedAt: string;
  readonly mayDecide: boolean;
  readonly file: { readonly name: string; readonly size: number; readonly mediaType: string };
}

/** One page of them (S-112): `next` is set when more wait than the page shows. */
export interface WaitingFilePage {
  readonly holds: readonly WaitingFile[];
  /** Left out by servers before S-112. */
  readonly next?: string | null;
}

export const waitingFilesKey = ["file-holds"] as const;

/** The file changes waiting for approval that the person may see. */
export function useWaitingFiles(siteId: string) {
  return useQuery({
    queryKey: waitingFilesKey,
    queryFn: () => api<WaitingFilePage>("/api/file-holds", { site: siteId }),
  });
}

/** Approves or rejects one file change (the server checks the publish permission). */
export function decideWaitingFile(siteId: string, holdId: string, decision: "approve" | "reject") {
  return api(`/api/file-holds/${encodeURIComponent(holdId)}/${decision}`, {
    site: siteId,
    method: "POST",
  });
}

/**
 * The same key as System settings' Publishing tab (`APPROVAL_STEP_KEY`), so
 * a change made there is what the record screens show next.
 */
export const approvalStepKey = ["approval-step"] as const;

/**
 * Whether the organization reviews records before they are published
 * (T-035a, D-137): anyone signed in may read it. The record screens offer
 * Publish by it (S-085b); until it is read, and if it can't be, Publish is
 * offered as before and the server decides.
 */
export function useApprovalStep() {
  return useQuery({
    queryKey: approvalStepKey,
    queryFn: () => api<{ required: boolean }>("/api/organization/approval-step"),
    staleTime: 60_000,
  });
}
