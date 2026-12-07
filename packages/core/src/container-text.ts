/**
 * Box and folder text into containers (T-133e2, T-133e3; D-290).
 *
 * Records imported from EAD, or typed before containers existed, say where
 * they are as text in the staff storage-location field: "Box 1; Folder 2".
 * `parseContainerText` reads such text as a chain of containers, outermost
 * first; `planContainerLinks` matches each chain under one chosen place
 * (a shelf, a room) to the containers already there, lists the ones to
 * make, and the placement of each record, or says why a record can't be
 * placed. Nothing here saves anything: the service checks the plan with the
 * whole storage and writes it under the storage lock.
 *
 * The rules, chosen to be safe rather than clever:
 * - The text is split at `;`. Each part is a container type (letters and
 *   spaces: "Box", "Oversize folder") and an indicator (one word of
 *   letters, digits, `.`, `_`, `/` or `-`: "12", "3A", "2-3"). Any part that
 *   isn't (a shelf mark with commas, a sentence) leaves the whole record
 *   unplaced (`unreadable`), listed for staff.
 * - A container matches when its type and indicator are the same ignoring
 *   case, or, with no type and indicator recorded, its name is "Type
 *   Indicator". Two matches are `ambiguous`; the record is listed, not
 *   guessed.
 * - A record that has ever moved is left alone (`already_placed`): its
 *   history says where it is.
 * - A new container is filed one storage level below the place or box it
 *   goes in; past the last level the record is listed (`too_deep`). A new
 *   name already used by another place there is listed (`name_taken`).
 */
import { fold, locationChildren, storageLocation, whereabouts } from "./storage.js";
import type { LocationId, LocationIndex, MoveLog, StorageLocation } from "./storage.js";
import type { RecordId } from "./record-id.js";

/** One container named in the text: "Box 12" is `{ type: "Box", indicator: "12" }`. */
export interface TextContainer {
  readonly type: string;
  readonly indicator: string;
}

const TYPE = /^[A-Za-z][A-Za-z ]{0,58}[A-Za-z]$|^[A-Za-z]$/;
const INDICATOR = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$/;

/** The most records one plan looks at. */
export const MAX_LINK_RECORDS = 2000;
/** The most new containers one plan may make. */
export const MAX_NEW_CONTAINERS = 500;

/** "Box 1; Folder 2" as a chain, outermost first, or undefined when it can't be read. */
export function parseContainerText(text: unknown): readonly TextContainer[] | undefined {
  if (typeof text !== "string") return undefined;
  const parts = text
    .split(";")
    .map((p) => p.trim().replace(/\s+/g, " "))
    .filter((p) => p !== "");
  if (parts.length === 0 || parts.length > 8) return undefined;
  const chain: TextContainer[] = [];
  for (const part of parts) {
    const at = part.lastIndexOf(" ");
    if (at < 1) return undefined;
    const type = part.slice(0, at);
    const indicator = part.slice(at + 1);
    if (!TYPE.test(type) || !INDICATOR.test(indicator)) return undefined;
    // "Box 1; Box 2" is two boxes side by side, not one in the other: not guessed.
    if (chain.some((c) => fold(c.type) === fold(type))) return undefined;
    chain.push({ type, indicator });
  }
  return chain;
}

/** Every location under `id`, at any depth. */
function below(index: LocationIndex, id: LocationId): StorageLocation[] {
  const out: StorageLocation[] = [];
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const kid of locationChildren(index, next)) {
      out.push(kid);
      queue.push(kid.id);
    }
  }
  return out;
}

/** A container the plan makes. `parent` is an existing location or an earlier new one's `key`. */
export interface NewContainer {
  readonly key: string;
  readonly parent: { readonly existing: LocationId } | { readonly made: string };
  readonly name: string;
  readonly containerType: string;
  readonly indicator: string;
  readonly level: number;
}

export type LinkTarget = { readonly existing: LocationId } | { readonly made: string };

export type UnplacedReason =
  "unreadable" | "ambiguous" | "already_placed" | "too_deep" | "name_taken" | "too_many";

export interface ContainerLinkPlan {
  readonly make: readonly NewContainer[];
  readonly place: readonly { readonly recordId: RecordId; readonly into: LinkTarget }[];
  readonly unplaced: readonly {
    readonly recordId: RecordId;
    readonly text: string;
    readonly reason: UnplacedReason;
  }[];
}

/**
 * Plan placing each record in the containers its text names, under
 * `placeId`. `undefined` when the place isn't in the index or is outside
 * the organization. Records with empty text are skipped. Never throws.
 */
export function planContainerLinks(
  index: LocationIndex,
  log: MoveLog,
  placeId: LocationId,
  items: readonly { readonly recordId: RecordId; readonly text: string }[],
): ContainerLinkPlan | undefined {
  const place = storageLocation(index, placeId);
  if (place === undefined || place.kind === "external" || place.level === undefined) {
    return undefined;
  }
  const levels = index.levels.length;
  const make: NewContainer[] = [];
  const madeByKey = new Map<string, NewContainer>();
  const place_: { recordId: RecordId; into: LinkTarget }[] = [];
  const unplaced: { recordId: RecordId; text: string; reason: UnplacedReason }[] = [];
  for (const { recordId, text } of items.slice(0, MAX_LINK_RECORDS)) {
    if (text.trim() === "") continue;
    const where = whereabouts(log, recordId);
    if (!where.ok || where.value !== null) {
      unplaced.push({ recordId, text, reason: "already_placed" });
      continue;
    }
    const chain = parseContainerText(text);
    if (chain === undefined) {
      unplaced.push({ recordId, text, reason: "unreadable" });
      continue;
    }
    let at: LinkTarget = { existing: place.id };
    let atLevel = place.level;
    let atKey = place.id as string;
    let problem: UnplacedReason | undefined;
    const pending: NewContainer[] = [];
    for (const [step, c] of chain.entries()) {
      const key = `${atKey}\u0000${fold(c.type)}\u0000${fold(c.indicator)}`;
      const name = `${c.type} ${c.indicator}`;
      const made = madeByKey.get(key) ?? pending.find((p) => p.key === key);
      if (made !== undefined) {
        at = { made: made.key };
        atLevel = made.level;
        atKey = key;
        continue;
      }
      if ("existing" in at) {
        const kids = locationChildren(index, at.existing);
        // The outermost box may sit anywhere under the place (on a shelf in
        // the room chosen); the ones inside it, directly in it.
        const candidates: readonly StorageLocation[] =
          step === 0 ? below(index, at.existing) : kids;
        const matches = candidates.filter(
          (k) =>
            k.container === true &&
            (k.containerType !== undefined && k.indicator !== undefined
              ? fold(k.containerType) === fold(c.type) && fold(k.indicator) === fold(c.indicator)
              : fold(k.name) === fold(name)),
        );
        if (matches.length > 1) {
          problem = "ambiguous";
          break;
        }
        const found = matches[0];
        if (found !== undefined) {
          at = { existing: found.id };
          atLevel = found.level ?? atLevel + 1;
          atKey = key;
          continue;
        }
        if (kids.some((k) => fold(k.name) === fold(name))) {
          problem = "name_taken";
          break;
        }
      }
      // At the level named for its type ("Box"), when that is below; else one down.
      const named = index.levels.findIndex((l) => fold(l) === fold(c.type));
      const level = named > atLevel ? named : atLevel + 1;
      if (level >= levels) {
        problem = "too_deep";
        break;
      }
      const fresh: NewContainer = {
        key,
        parent: at,
        name,
        containerType: c.type,
        indicator: c.indicator,
        level,
      };
      pending.push(fresh);
      at = { made: key };
      atLevel = fresh.level;
      atKey = key;
    }
    if (problem === undefined && make.length + pending.length > MAX_NEW_CONTAINERS) {
      problem = "too_many";
    }
    if (problem !== undefined) {
      unplaced.push({ recordId, text, reason: problem });
      continue;
    }
    for (const p of pending) {
      madeByKey.set(p.key, p);
      make.push(p);
    }
    place_.push({ recordId, into: at });
  }
  return Object.freeze({
    make: Object.freeze(make),
    place: Object.freeze(place_),
    unplaced: Object.freeze(unplaced),
  });
}
