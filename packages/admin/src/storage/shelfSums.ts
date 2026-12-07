/**
 * The shelf report's sums (T-133c3, D-290), worked out in the browser from
 * `GET /api/storage`: for each place that isn't a container (a room, a
 * shelf, a case), the containers on it (directly, or inside another place
 * that isn't a container), how many have a profile, and the space those
 * profiles take in cubic feet. Containers inside containers (folders in a
 * box) are counted with their box, not again.
 */
import type { ContainerProfile, StorageLocation, StorageView } from "./queries";

export interface ShelfLine {
  readonly location: StorageLocation;
  /** Its path, top first: "Archive room › Shelf A". */
  readonly label: string;
  /** The outermost containers on it. */
  readonly containers: number;
  /** Of those, how many have no profile (their space is unknown). */
  readonly withoutProfile: number;
  /** The space the profiled containers take, in cubic feet (inside dimensions). */
  readonly cubicFeet: number;
}

const CUBIC_INCHES_PER_FOOT = 1728;
const CM_PER_INCH = 2.54;

/** A profile's inside volume in cubic feet. */
export function cubicFeetOf(
  p: Pick<ContainerProfile, "width" | "height" | "depth" | "unit">,
): number {
  const inches = p.unit === "cm" ? 1 / CM_PER_INCH : 1;
  return (p.width * inches * (p.height * inches) * (p.depth * inches)) / CUBIC_INCHES_PER_FOOT;
}

export function shelfReport(view: StorageView): readonly ShelfLine[] {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const profiles = new Map(view.profiles.map((p) => [p.profile.id, p.profile]));
  const label = (l: StorageLocation): string => {
    const names: string[] = [];
    let at: StorageLocation | undefined = l;
    for (let i = 0; at !== undefined && i < 16; i += 1) {
      names.unshift(at.name);
      at = at.parentId === undefined ? undefined : byId.get(at.parentId);
    }
    return names.join(" › ");
  };
  const lines = new Map<
    string,
    { containers: number; withoutProfile: number; cubicFeet: number }
  >();
  for (const { location } of view.locations) {
    if (location.container !== true) continue;
    const parent = location.parentId === undefined ? undefined : byId.get(location.parentId);
    // Only the outermost container: one whose place isn't itself a container.
    if (parent === undefined || parent.container === true) continue;
    const line = lines.get(parent.id) ?? { containers: 0, withoutProfile: 0, cubicFeet: 0 };
    line.containers += 1;
    const profile = location.profileId === undefined ? undefined : profiles.get(location.profileId);
    if (profile === undefined) line.withoutProfile += 1;
    else line.cubicFeet += cubicFeetOf(profile);
    lines.set(parent.id, line);
  }
  const out: ShelfLine[] = [];
  for (const [id, line] of lines) {
    const location = byId.get(id);
    if (location !== undefined) out.push({ location, label: label(location), ...line });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}

/** "2.3" (one decimal place, at least 0.1 when anything is there). */
export function feetText(cubicFeet: number): string {
  if (cubicFeet === 0) return "0";
  return Math.max(cubicFeet, 0.1).toFixed(1);
}
