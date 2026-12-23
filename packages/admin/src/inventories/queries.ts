/**
 * The staff API's inventory checks (T-148a, D-501) for the admin's screens,
 * through the fetch wrapper (D-073), with the working site. In memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export type Outcome = "pending" | "in_place" | "elsewhere" | "missing";

export type Scope =
  | { readonly kind: "site" }
  | { readonly kind: "location"; readonly locationId: string }
  | { readonly kind: "set"; readonly setId: string };

export interface InventorySummary {
  readonly id: string;
  readonly siteId: string;
  readonly name: string;
  readonly scope: Scope;
  readonly scopeLabel: string | null;
  readonly state: "open" | "finished";
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly movesApplied: boolean;
  readonly version: number;
  readonly counts: Readonly<Record<Outcome, number>>;
}

export interface InventoryEntry {
  readonly recordId: string;
  readonly title: string | null;
  readonly expectedLabel: string | null;
  readonly outcome: Outcome;
  readonly foundLocationId: string | null;
  readonly foundLabel: string | null;
  readonly note: string | null;
  readonly applied: boolean;
  /** Whose it is when it isn't ours (S-633); absent from an older server's reply. */
  readonly owner?: { readonly from: "loan" | "intake"; readonly name: string | null } | null;
}

export interface InventoryView extends InventorySummary {
  readonly entries: readonly InventoryEntry[];
  readonly skipped: number;
}

export interface MissingRecord {
  readonly recordId: string;
  readonly title: string | null;
  readonly inventoryId: string;
  readonly inventoryName: string;
  readonly since: string;
  readonly expectedLabel: string | null;
}

const enc = encodeURIComponent;

export const inventoriesKey = (siteId: string) => ["inventories", siteId] as const;
export const inventoryKey = (siteId: string, id: string) => ["inventory", siteId, id] as const;
export const missingKey = (siteId: string) => ["inventories-missing", siteId] as const;

export function useInventories(siteId: string) {
  return useQuery({
    queryKey: inventoriesKey(siteId),
    queryFn: async () =>
      (await api<{ inventories: InventorySummary[] }>("/api/inventories", { site: siteId }))
        .inventories,
  });
}

export function useInventory(siteId: string, id: string) {
  return useQuery({
    queryKey: inventoryKey(siteId, id),
    queryFn: async () =>
      (await api<{ inventory: InventoryView }>(`/api/inventories/${enc(id)}`, { site: siteId }))
        .inventory,
    refetchOnWindowFocus: false,
  });
}

export function useMissing(siteId: string) {
  return useQuery({
    queryKey: missingKey(siteId),
    queryFn: async () =>
      (await api<{ missing: MissingRecord[] }>("/api/missing-records", { site: siteId })).missing,
  });
}

export async function startInventory(
  siteId: string,
  input: { name: string; scope: Scope },
): Promise<InventoryView> {
  return (
    await api<{ inventory: InventoryView }>("/api/inventories", {
      method: "POST",
      site: siteId,
      body: { siteId, ...input },
    })
  ).inventory;
}

export async function markRecord(
  siteId: string,
  id: string,
  mark: {
    recordId: string;
    action: "found" | "missing" | "undo";
    locationId?: string;
    note?: string;
  },
): Promise<InventoryView> {
  return (
    await api<{ inventory: InventoryView }>(`/api/inventories/${enc(id)}/marks`, {
      method: "POST",
      site: siteId,
      body: mark,
    })
  ).inventory;
}

export async function finishInventory(
  siteId: string,
  id: string,
  input: { expectedVersion: number; applyMoves: boolean },
): Promise<InventoryView> {
  return (
    await api<{ inventory: InventoryView }>(`/api/inventories/${enc(id)}/finish`, {
      method: "POST",
      site: siteId,
      body: { ...input, confirm: true },
    })
  ).inventory;
}
