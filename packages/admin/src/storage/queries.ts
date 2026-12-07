/**
 * The staff API's storage routes (T-133b, D-290) for the Storage screen
 * (T-133c1), through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Storage belongs to the organization,
 * not a site, and is staff-only. Everything stays in the Query cache, in
 * memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export const STORAGE_KEY = ["storage"] as const;

export interface StorageLocation {
  readonly id: string;
  readonly kind: "storage" | "display" | "external";
  readonly name: string;
  readonly level?: number;
  readonly parentId?: string;
  readonly container?: true;
  readonly containerType?: string;
  readonly indicator?: string;
  readonly barcode?: string;
  readonly profileId?: string;
  readonly agentId?: string;
  readonly note?: string;
}

export interface ContainerProfile {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly unit: "in" | "cm";
  readonly note?: string;
}

export interface StorageView {
  readonly levels: { readonly levels: readonly string[] };
  readonly levelsVersion: number;
  readonly locations: readonly { readonly location: StorageLocation; readonly version: number }[];
  readonly profiles: readonly { readonly profile: ContainerProfile; readonly version: number }[];
}

/** The container types the screen suggests (D-290); any one line is allowed. */
export const CONTAINER_TYPES: readonly string[] = [
  "Box",
  "Folder",
  "Oversize folder",
  "Map drawer",
  "Shelf",
];

const enc = encodeURIComponent;

export function useStorage() {
  return useQuery({ queryKey: STORAGE_KEY, queryFn: () => api<StorageView>("/api/storage") });
}

/** A location's fields as the API takes them: everything but its ID. */
export type LocationFields = Omit<StorageLocation, "id">;

/** A new location (`id` null), or the whole location again from the version read. */
export function saveLocation(
  id: string | null,
  location: LocationFields,
  version: number,
): Promise<{ location: StorageLocation; version: number }> {
  return id === null
    ? api("/api/storage/locations", { method: "POST", body: { location } })
    : api(`/api/storage/locations/${enc(id)}`, {
        method: "PUT",
        body: { location },
        ifMatch: version,
      });
}

export type ProfileFields = Omit<ContainerProfile, "id">;

export function saveProfile(
  id: string | null,
  profile: ProfileFields,
  version: number,
): Promise<{ profile: ContainerProfile; version: number }> {
  return id === null
    ? api("/api/storage/profiles", { method: "POST", body: { profile } })
    : api(`/api/storage/profiles/${enc(id)}`, {
        method: "PUT",
        body: { profile },
        ifMatch: version,
      });
}

/** "15 x 10 x 5 in". */
export function sizeText(p: Pick<ContainerProfile, "width" | "height" | "depth" | "unit">): string {
  return `${String(p.width)} x ${String(p.height)} x ${String(p.depth)} ${p.unit}`;
}
