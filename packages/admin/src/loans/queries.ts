/**
 * The staff API's loan routes (T-076a, D-191) for the admin's screens
 * (T-076b2), through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Loans belong to the organization, not a
 * site. Everything stays in the Query cache, in memory only.
 */
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { ReadRecordReply } from "../records/model";
import type { LoanDetail, LoanVersion, LoanView, LoanState, UnexplainedMoves } from "./model";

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

/** What a record is called: its title, or null when the person may not open it. */
export function useRecordTitles(ids: readonly string[]): ReadonlyMap<string, string | null> {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: ["record-title", id] as const,
      queryFn: async (): Promise<string | null> => {
        try {
          const reply = await api<ReadRecordReply>(`/api/records/${enc(id)}`);
          return reply.record.title;
        } catch {
          return null;
        }
      },
      staleTime: 60_000,
    })),
  });
  const titles = new Map<string, string | null>();
  unique.forEach((id, i) => {
    const data = results[i]?.data;
    if (data !== undefined) titles.set(id, data);
  });
  return titles;
}
