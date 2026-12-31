/**
 * The storage places' whole names ("Archive room › Shelf A › Box 3") for the
 * modules that name places but move nothing (S-555). Loaded on first use
 * with them. STAFF ONLY, as storage is (D-040).
 */
import {
  DEFAULT_STORAGE_LEVELS,
  indexLocations,
  indexMoves,
  isLocationId,
  locationLabel,
  whereabouts,
  type LocationIndex,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { readStorage, type Queryable, type StoredStorage } from "@oculus/db";
import { siteOfPlace } from "./storage-sites.js";

export interface Places {
  readonly stored: StoredStorage;
  readonly index: LocationIndex | undefined;
  /** The place's whole name, or undefined when there is no such place. */
  readonly label: (locationId: string) => string | undefined;
  /** The site whose storage the place is in (S-3540), or null when there is no such place. */
  readonly siteOf: (locationId: string) => string | null;
  /** Where each record is now: the place's ID and whole name; never placed ones left out. */
  readonly whereAre: (
    recordIds: Iterable<string>,
  ) => ReadonlyMap<string, { readonly locationId: string; readonly label: string }>;
}

/** The organization's places as stored now. */
export async function readPlaces(tx: Queryable, org: OrganizationId): Promise<Places> {
  const stored = await readStorage(tx, org);
  const made = indexLocations(
    stored.levels?.definition ?? { organizationId: org, levels: [...DEFAULT_STORAGE_LEVELS] },
    stored.locations.map((l) => l.definition),
    stored.profiles.map((p) => p.definition),
  );
  const index = made.ok ? made.value : undefined;
  return Object.freeze({
    stored,
    index,
    label: (id: string) =>
      index === undefined || !isLocationId(id) ? undefined : locationLabel(index, id),
    siteOf: (id: string) =>
      siteOfPlace(
        stored.locations.find((l) => (l.definition as { id?: unknown }).id === id)?.definition,
      ),
    whereAre: (recordIds: Iterable<string>) => {
      const out = new Map<string, { locationId: string; label: string }>();
      if (index === undefined) return out;
      const log = indexMoves(index, stored.moves);
      if (!log.ok) return out;
      for (const id of recordIds) {
        const found = whereabouts(log.value, id as RecordId);
        if (found.ok && found.value !== null) {
          out.set(id, { locationId: found.value.current.id, label: found.value.currentLabel });
        }
      }
      return out;
    },
  });
}
