/**
 * The staff API's accession and donor routes (T-073a, D-156) for the
 * admin's screens (T-073b), through the fetch wrapper (D-073): versions go
 * as `If-Match`, a first contact save as `If-None-Match: *`, every change
 * with the CSRF token. Accessions belong to the organization, not a site,
 * so no working site is named. Everything stays in the Query cache, in
 * memory only; signing out clears it.
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import type { ReadRecordReply } from "../records/model";
import type {
  AccessionFileEntry,
  AccessionPage,
  AccessionView,
  ContactView,
  DeedEvent,
  DeedOfGiftReply,
  DonorContact,
  DonorList,
  SavedAccession,
} from "./model";

export const ACCESSIONS_KEY = ["accessions"] as const;
export const accessionKey = (id: string) => ["accession", id] as const;
export const accessionFilesKey = (id: string) => ["accession", id, "files"] as const;
export const deedHistoryKey = (id: string) => ["accession", id, "deed-history"] as const;
export const deedOfGiftKey = (recordId: string) => ["record", recordId, "deed-of-gift"] as const;
export const DONORS_KEY = ["donors"] as const;
export const contactKey = (agentId: string) => ["donor-contact", agentId] as const;

const enc = encodeURIComponent;

/** One page of the organization's accessions, newest first (200 a page). */
export function listAccessions(
  before?: string | null,
  only: {
    /** This agent's accessions only. */
    readonly donor?: string;
    /** Those whose deed is still missing or out for signing. */
    readonly deed?: "waiting";
  } = {},
): Promise<AccessionPage> {
  const query = [
    ...(only.donor === undefined ? [] : [`donor=${enc(only.donor)}`]),
    ...(only.deed === undefined ? [] : [`deed=${only.deed}`]),
    ...(before === undefined || before === null ? [] : [`before=${enc(before)}`]),
  ].join("&");
  return api<AccessionPage>(query === "" ? "/api/accessions" : `/api/accessions?${query}`);
}

/** The donors the person may see (T-073c1), latest gift first. */
export function listDonors(): Promise<DonorList> {
  return api<DonorList>("/api/donors");
}

export function useDonors() {
  return useQuery({ queryKey: DONORS_KEY, queryFn: listDonors });
}

/**
 * The donor's name: from the donor list, else their own record's title.
 * Someone who has given only money is in no accession, so not in that list
 * (S-1797). `pending` until it is known, or known not to be readable.
 */
export function useDonorName(agentId: string): {
  readonly name: string | undefined;
  readonly pending: boolean;
} {
  const donors = useDonors();
  const listed = donors.data?.donors.find((d) => d.agentId === agentId)?.label;
  const ask = !donors.isPending && listed === undefined;
  const record = useQuery({
    queryKey: ["donor-name", agentId],
    queryFn: async () => {
      try {
        const reply = await api<ReadRecordReply>(`/api/records/${enc(agentId)}`);
        return reply.record.title;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return "";
        throw error;
      }
    },
    enabled: ask,
    retry: false,
  });
  const title = record.data === undefined || record.data === "" ? undefined : record.data;
  return { name: listed ?? title, pending: donors.isPending || (ask && record.isPending) };
}

/** A record found by `searchCatalog`. */
export interface CatalogHit {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
}

/**
 * Records of `kinds` whose text matches `q` (T-073c1), on every whole site
 * the person sees (the items list's route with no working site): at most 25.
 * The server chooses the kinds: 25 of any kind could all be objects that
 * name a donor, and the donor never listed (S-1793).
 */
export async function searchCatalog(q: string, kinds: readonly string[]): Promise<CatalogHit[]> {
  const query = new URLSearchParams({ q: q.trim(), kind: kinds.join(","), limit: "25" });
  const reply = await api<{ records: CatalogHit[] }>(`/api/records?${query.toString()}`);
  return reply.records.map((r) => ({ recordId: r.recordId, title: r.title, kind: r.kind }));
}

export function readAccession(id: string): Promise<AccessionView> {
  return api<AccessionView>(`/api/accessions/${enc(id)}`);
}

export function createAccession(accession: unknown): Promise<SavedAccession> {
  return api<SavedAccession>("/api/accessions", { method: "POST", body: { accession } });
}

/** The whole accession again, from the version read. */
export function updateAccession(
  id: string,
  accession: unknown,
  version: number,
): Promise<SavedAccession> {
  return api<SavedAccession>(`/api/accessions/${enc(id)}`, {
    method: "PUT",
    body: { accession },
    ifMatch: version,
  });
}

export function readContact(agentId: string): Promise<ContactView> {
  return api<ContactView>(`/api/donors/${enc(agentId)}/contact`);
}

/** `version` undefined: the first save (`If-None-Match: *`). */
export function saveContact(
  agentId: string,
  contact: DonorContact,
  version: number | undefined,
): Promise<ContactView> {
  return api<ContactView>(`/api/donors/${enc(agentId)}/contact`, {
    method: "PUT",
    body: { contact },
    ...(version === undefined ? { ifNoneMatch: true } : { ifMatch: version }),
  });
}

export function removeContact(agentId: string, version: number): Promise<{ deleted: true }> {
  return api<{ deleted: true }>(`/api/donors/${enc(agentId)}/contact`, {
    method: "DELETE",
    ifMatch: version,
  });
}

export function accessionFilesPath(id: string): string {
  return `/api/accessions/${enc(id)}/files`;
}

export function accessionFileUrl(id: string, fileId: string, what: "content" | "view"): string {
  return `${accessionFilesPath(id)}/${enc(fileId)}/${what}`;
}

/** `background`: a timed re-read while scans run, not the person's own doing (D-098). */
export function listAccessionFiles(
  id: string,
  options: { readonly background?: boolean } = {},
): Promise<{ files: AccessionFileEntry[]; maxFileBytes: number | null }> {
  return api(accessionFilesPath(id), options.background === true ? { background: true } : {});
}

/**
 * The item's "Deed of gift" panel (T-066a's route): the accession that
 * produced the record, read with the working site as the record is. 403
 * for people without donor permissions.
 */
export function readDeedOfGift(recordId: string, siteId: string): Promise<DeedOfGiftReply> {
  return api<DeedOfGiftReply>(`/api/records/${enc(recordId)}/deed-of-gift`, { site: siteId });
}

export function removeAccessionFile(id: string, fileId: string): Promise<unknown> {
  return api(`${accessionFilesPath(id)}/${enc(fileId)}`, { method: "DELETE" });
}

export function readDeedHistory(id: string): Promise<{ events: DeedEvent[] }> {
  return api(`/api/accessions/${enc(id)}/deed-history`);
}

/**
 * Withdraws (unpublishes) one record (D-075): reads it for its version
 * and state first. Answers `"not_published"` when it is no longer
 * published, so nothing is sent.
 */
export async function withdrawRecord(recordId: string): Promise<"withdrawn" | "not_published"> {
  const path = `/api/records/${enc(recordId)}`;
  const record = await api<ReadRecordReply>(path);
  if (record.state !== "published") return "not_published";
  await api(`${path}/withdraw`, { method: "POST", body: {}, ifMatch: record.version });
  return "withdrawn";
}

/**
 * The accessions, a page at a time ("Show more"). The sidebar asks for the
 * same first page: a 403 (no Donor relations) hides its links.
 */
export function useAccessionPages() {
  return useInfiniteQuery({
    queryKey: ACCESSIONS_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listAccessions(pageParam),
    getNextPageParam: (last) => last.next,
  });
}

/** One donor's accessions, however long ago, a page at a time (S-1795). */
export function useDonorAccessions(agentId: string) {
  return useInfiniteQuery({
    queryKey: [...ACCESSIONS_KEY, "donor", agentId],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listAccessions(pageParam, { donor: agentId }),
    getNextPageParam: (last) => last.next,
  });
}

/** Every accession whose deed is still waiting, however old, a page at a time (S-1795). */
export function useWaitingDeeds() {
  return useInfiniteQuery({
    queryKey: [...ACCESSIONS_KEY, "deeds-waiting"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listAccessions(pageParam, { deed: "waiting" }),
    getNextPageParam: (last) => last.next,
  });
}

export function useAccession(id: string | undefined) {
  return useQuery({
    queryKey: accessionKey(id ?? ""),
    queryFn: () => readAccession(id ?? ""),
    enabled: id !== undefined,
  });
}

/** The organization's identifier types, for the number's type (403 for some roles). */
export function useIdentifierTypes() {
  return useQuery({
    queryKey: ["identifier-types"],
    queryFn: async () =>
      (
        await api<{
          identifierTypes: { type: { key: string; label: string; public?: boolean } }[];
        }>("/api/identifier-types")
      ).identifierTypes.map((t) => t.type),
    staleTime: 60_000,
  });
}
