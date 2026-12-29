/**
 * The staff API's saved sets (T-147a, D-353) for the admin's screens
 * (T-147d), through the fetch wrapper (D-073), always with the working site
 * (`X-Oculus-Site`): a set is shared with that site's staff, and its
 * records are read as the reader sees that site. In memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

/** A set as listed: its name and size, never its records. */
export interface SetSummary {
  readonly id: string;
  readonly name: string;
  readonly shared: boolean;
  /** Shared, but with another site's staff than the working site's (S-2003). */
  readonly sharedElsewhere?: boolean;
  readonly mine: boolean;
  readonly size: number;
  readonly version: number;
  readonly updatedAt: string;
}

/** A set as read: the records the reader may see here, and how many others it holds. */
export interface SetView extends SetSummary {
  readonly description?: string;
  readonly query?: string;
  readonly records: readonly {
    readonly id: string;
    readonly kind: string;
    readonly title: string;
  }[];
  readonly hidden: number;
  /** For its owner: how many were deleted since; a save goes without them (S-1436). */
  readonly deleted?: number;
}

/** What a save sends. */
export interface SetInput {
  readonly name: string;
  readonly shared: boolean;
  readonly description?: string;
  readonly query?: string;
  readonly recordIds: readonly string[];
}

const enc = encodeURIComponent;

export const setsKey = (siteId: string) => ["record-sets", siteId] as const;
export const setKey = (siteId: string, id: string) => ["record-set", siteId, id] as const;

export function useSets(siteId: string) {
  return useQuery({
    queryKey: setsKey(siteId),
    queryFn: async () => (await api<{ sets: SetSummary[] }>("/api/sets", { site: siteId })).sets,
  });
}

export function useSet(siteId: string, id: string) {
  return useQuery({
    queryKey: setKey(siteId, id),
    queryFn: async () =>
      (await api<{ set: SetView }>(`/api/sets/${enc(id)}`, { site: siteId })).set,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/**
 * Saves a set: a new one (`version` 0, a fresh ID) or the person's own at
 * `version`. Whatever is not sent is not kept: the description and search
 * go only when given.
 */
export async function saveSet(
  siteId: string,
  id: string,
  version: number,
  input: SetInput,
): Promise<SetView> {
  const contents = {
    ...(input.description === undefined || input.description.trim() === ""
      ? {}
      : { description: input.description.trim() }),
    ...(input.query === undefined || input.query.trim() === ""
      ? {}
      : { query: input.query.trim() }),
    recordIds: [...input.recordIds],
  };
  return (
    await api<{ set: SetView }>(`/api/sets/${enc(id)}`, {
      method: "PUT",
      site: siteId,
      body: { name: input.name.trim(), shared: input.shared, contents, expectedVersion: version },
    })
  ).set;
}

export async function deleteSet(siteId: string, id: string, version: number): Promise<void> {
  await api(`/api/sets/${enc(id)}?version=${String(version)}`, { method: "DELETE", site: siteId });
}
