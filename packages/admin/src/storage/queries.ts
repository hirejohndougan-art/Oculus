/**
 * The staff API's storage routes (T-133b, D-290) for the Storage screen
 * (T-133c1), through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Each site keeps its own storage (S-3540),
 * so every call names the working site; it is staff-only. Everything stays in the Query cache, in
 * memory only.
 */
import { useQueries, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "../api";
import { useMe } from "../frame/useMe";
import { siteToStart } from "../frame/workingSite";
import type { ReadRecordReply } from "../records/model";
import { t } from "../i18n";

export const STORAGE_KEY = ["storage"] as const;

export const STORAGE_NOT_PERMITTED = () => t("admin.storage.queries.you_can_t_see_storage_you");

export interface StorageLocation {
  readonly id: string;
  /** The site whose storage it is (S-3540). */
  readonly siteId?: string;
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
  readonly environment?: string;
  readonly security?: string;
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
export const CONTAINER_TYPES = (): readonly string[] => [
  t("admin.storage.queries.box"),
  t("admin.storage.queries.folder"),
  t("admin.storage.queries.oversize_folder"),
  t("admin.storage.queries.map_drawer"),
  t("admin.storage.queries.shelf"),
];

const enc = encodeURIComponent;

/** The working site as a call names it; none while a person has no site. */
const on = (site: string | undefined) => (site === undefined ? {} : { site });

/**
 * The site whose storage the screens work in: the one whose page is open,
 * else the one last worked in, as the sidebar shows it.
 */
export function useStorageSite(): string | undefined {
  const { siteId } = useParams();
  const me = useMe().data;
  if (siteId !== undefined) return siteId;
  return me === undefined
    ? undefined
    : siteToStart({
        userId: me.userId,
        sites: me.sites.filter((s) => s.organizationId === me.organizationId),
      });
}

/** The working site's own places (S-3540). */
export function useStorage() {
  const site = useStorageSite();
  const asked = useMe().isFetched || site !== undefined;
  return useQuery({
    queryKey: [...STORAGE_KEY, "places", site ?? null],
    queryFn: () => readStorage(site),
    enabled: asked,
  });
}

export function readStorage(site: string | undefined): Promise<StorageView> {
  return api<StorageView>("/api/storage", on(site));
}

/** Every location's path, "Room › Shelf": each worked out once, however many are asked for. */
export function pathsOf(view: StorageView): (id: string | undefined) => string {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const paths = new Map<string, string>();
  const pathOf = (id: string | undefined): string => {
    const l = id === undefined ? undefined : byId.get(id);
    if (l === undefined) return "";
    const known = paths.get(l.id);
    if (known !== undefined) return known;
    const above = l.parentId === l.id ? "" : pathOf(l.parentId);
    const path = above === "" ? l.name : `${above} › ${l.name}`;
    paths.set(l.id, path);
    return path;
  };
  return pathOf;
}

/** Every place but the outside ones, by path. */
export function ownPlaces(view: StorageView): { readonly id: string; readonly label: string }[] {
  const path = pathsOf(view);
  return view.locations
    .filter((l) => l.location.kind !== "external")
    .map((l) => ({ id: l.location.id, label: path(l.location.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The places boxes can go in or on, by path: every one with a storage level below it. */
export function boxPlaces(view: StorageView): { readonly id: string; readonly label: string }[] {
  const pathOf = pathsOf(view);
  const deepest = view.levels.levels.length - 1;
  return view.locations
    .map((l) => l.location)
    .filter((l) => l.kind !== "external" && l.level !== undefined && l.level < deepest)
    .map((l) => ({ id: l.id, label: pathOf(l.id) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}

/** A location's fields as the API takes them: everything but its ID. */
export type LocationFields = Omit<StorageLocation, "id">;

/** A new location (`id` null), or the whole location again from the version read. */
export function saveLocation(
  id: string | null,
  location: LocationFields,
  version: number,
  site: string | undefined,
): Promise<{ location: StorageLocation; version: number }> {
  return id === null
    ? api("/api/storage/locations", { method: "POST", body: { location }, ...on(site) })
    : api(`/api/storage/locations/${enc(id)}`, {
        method: "PUT",
        body: { location },
        ifMatch: version,
        ...on(site),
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

/** What is in a container (T-133c2): `GET /api/storage/locations/:id/contents`. */
export interface ContainerContents {
  readonly location: StorageLocation;
  readonly label: string;
  readonly profile: ContainerProfile | null;
  readonly inside: readonly { readonly location: StorageLocation; readonly label: string }[];
  readonly records: readonly {
    readonly recordId: string;
    readonly locationId: string;
    readonly position: string | null;
    /** Its name and home site (S-1884). */
    readonly title: string;
    readonly siteId: string | null;
  }[];
}

export const contentsKey = (id: string, within: boolean) =>
  ["storage", "contents", id, within] as const;

export function useContents(id: string, within: boolean) {
  return useQuery({
    queryKey: contentsKey(id, within),
    queryFn: () =>
      api<ContainerContents>(
        `/api/storage/locations/${enc(id)}/contents${within ? "?within=true" : ""}`,
      ),
  });
}

/** The site's container with this barcode (`404` when none has it). */
export function findBarcode(
  barcode: string,
  site: string | undefined,
): Promise<{ location: StorageLocation; version: number; label: string }> {
  return api(`/api/storage/barcodes/${enc(barcode.trim())}`, on(site));
}

/** Each record's title and home site, or null when the person may not open it. */
export function useRecordHeads(
  ids: readonly string[],
): ReadonlyMap<string, { readonly title: string; readonly siteId: string | null } | null> {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: ["record-head", id] as const,
      queryFn: async (): Promise<{ title: string; siteId: string | null } | null> => {
        try {
          const reply = await api<ReadRecordReply>(`/api/records/${enc(id)}`);
          return { title: reply.record.title, siteId: reply.record.siteId ?? null };
        } catch {
          return null;
        }
      },
      staleTime: 60_000,
    })),
  });
  const heads = new Map<string, { title: string; siteId: string | null } | null>();
  unique.forEach((id, i) => {
    const data = results[i]?.data;
    if (data !== undefined) heads.set(id, data);
  });
  return heads;
}

/** Many locations in one save (T-133f1): all or none. */
export function saveLocations(
  changes: readonly { locationId: string; expectedVersion: number; location: LocationFields }[],
): Promise<{ locations: { location: StorageLocation; version: number }[] }> {
  return api("/api/storage/location-changes", { method: "POST", body: { changes } });
}

/** Empty one container into another (T-133f1). */
export function mergeContainers(merge: {
  from: string;
  into: string;
  movedOn: string;
}): Promise<{ moved: number; rehoused: number }> {
  return api("/api/storage/merges", { method: "POST", body: { merge } });
}
