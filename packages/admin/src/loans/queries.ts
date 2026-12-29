/**
 * The staff API's loan routes (T-076a, D-191) for the admin's screens
 * (T-076b2), through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Loans belong to the organization, not a
 * site. Everything stays in the Query cache, in memory only.
 */
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  KeepChoice,
  LoanDetail,
  LoanState,
  LoanVersion,
  LoanView,
  UnexplainedMoves,
} from "./model";

export const LOANS_KEY = ["loans"] as const;
export const OVERDUE_KEY = ["loans", "overdue"] as const;
export const UNEXPLAINED_KEY = ["loans", "unexplained"] as const;
export const loanKey = (id: string) => ["loan", id] as const;
export const loanHistoryKey = (id: string) => ["loan", id, "history"] as const;

const enc = encodeURIComponent;

export function listLoans(): Promise<{ loans: LoanView[] }> {
  return api<{ loans: LoanView[] }>("/api/loans");
}

export function useLoans() {
  return useQuery({ queryKey: LOANS_KEY, queryFn: listLoans });
}

export function useOverdue() {
  return useQuery({
    queryKey: OVERDUE_KEY,
    queryFn: () => api<{ loans: LoanState[] }>("/api/loans/overdue"),
  });
}

export function useUnexplained() {
  return useQuery({
    queryKey: UNEXPLAINED_KEY,
    queryFn: () => api<UnexplainedMoves>("/api/loans/unexplained-moves"),
  });
}

export function readLoan(id: string): Promise<LoanDetail> {
  return api<LoanDetail>(`/api/loans/${enc(id)}`);
}

export function useLoan(id: string) {
  return useQuery({ queryKey: loanKey(id), queryFn: () => readLoan(id) });
}

export function useLoanHistory(id: string, enabled: boolean) {
  return useQuery({
    queryKey: loanHistoryKey(id),
    queryFn: () => api<{ versions: LoanVersion[] }>(`/api/loans/${enc(id)}/history`),
    enabled,
  });
}

/** The whole loan again, from the version read (`If-Match`). */
export function saveLoan(id: string, loan: unknown, version: number): Promise<LoanView> {
  return api<LoanView>(`/api/loans/${enc(id)}`, {
    method: "PUT",
    body: { loan },
    ifMatch: version,
  });
}

/** Renews a loan as a new one that continues it (T-076b2b): the new loan. */
export function renewLoan(id: string, renewal: unknown, version: number): Promise<LoanView> {
  return api<LoanView>(`/api/loans/${enc(id)}/renewals`, {
    method: "POST",
    body: { renewal },
    ifMatch: version,
  });
}

/** Gives a loan out a later end date, with a move for each item away (T-076b3). */
export function extendLoan(
  id: string,
  extension: unknown,
  version: number,
): Promise<{ readonly loan: LoanView }> {
  return api<{ loan: LoanView }>(`/api/loans/${enc(id)}/extensions`, {
    method: "POST",
    body: { extension },
    ifMatch: version,
  });
}

/** The accessions naming a borrowed item, to mark it kept by one (T-076b2b). */
export function useKeepChoices(id: string, recordId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["loan", id, "keep", recordId],
    queryFn: () =>
      api<{ accessions: readonly KeepChoice[] }>(
        `/api/loans/${enc(id)}/items/${enc(recordId)}/accessions`,
      ),
    enabled,
    retry: false,
  });
}

/** Everything that shows a loan, read again after a change to it. */
export function useRefreshLoans(): (id: string) => Promise<unknown> {
  const queries = useQueryClient();
  return (id) =>
    Promise.all(
      [loanKey(id), loanHistoryKey(id), LOANS_KEY, OVERDUE_KEY].map((queryKey) =>
        queries.invalidateQueries({ queryKey }),
      ),
    );
}

/** The most records asked about at once (the server's own limit). */
const TITLES_AT_ONCE = 50;

/**
 * What each record is called: its title, or null when the person may not open
 * it. Asked for 50 at a time, never one request a record (S-1802).
 */
export function useRecordTitles(ids: readonly string[]): ReadonlyMap<string, string | null> {
  const unique = [...new Set(ids)].sort();
  const lots: string[][] = [];
  for (let i = 0; i < unique.length; i += TITLES_AT_ONCE) {
    lots.push(unique.slice(i, i + TITLES_AT_ONCE));
  }
  const results = useQueries({
    queries: lots.map((lot) => ({
      queryKey: ["record-titles", ...lot] as const,
      queryFn: () =>
        api<{ titles: Readonly<Record<string, string>> }>(
          `/api/record-titles?ids=${lot.map(enc).join(",")}`,
        ),
      staleTime: 60_000,
    })),
  });
  const titles = new Map<string, string | null>();
  lots.forEach((lot, i) => {
    const data = results[i]?.data;
    if (data !== undefined) for (const id of lot) titles.set(id, data.titles[id] ?? null);
  });
  return titles;
}
