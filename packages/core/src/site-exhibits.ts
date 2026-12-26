/**
 * Where an exhibit's pages are (T-207a, D-1050; John, 2026-12-25): an
 * exhibit is a small site inside the site, and its pages are the children
 * of its main page (`coverPageId`), so each has an address under the main
 * page's: `/exhibits/railroads/depot`. A page saved in an exhibit at any
 * other address is put under it, keeping the last part of its own
 * (`/depot` becomes `/exhibits/railroads/depot`); when the main page moves,
 * its pages move with it. What was live answers at its old address by a
 * redirect, once the change is published.
 *
 * A standard page (Home, Contact, Privacy …) belongs to the site and stays
 * at its address, so none can be put in an exhibit; one that was in an
 * exhibit before this rule stays where it is. Pure.
 */
import {
  HOME_PAGE_ADDRESS,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_SEGMENTS,
  addressOk,
  keptPageAt,
} from "./site-page-parts.js";

/** One exhibit to place, with what is known of where its main page was. */
export interface ExhibitToPlace {
  readonly id: string;
  readonly title: string;
  readonly coverPageId: string;
  /** Those of its pages to look at: all of them, unless only some were changed. */
  readonly pageIds: readonly string[];
  /** Where its main page was before this change, if it was anywhere. */
  readonly coverWas?: string;
}

/** Why an exhibit's pages can't be put under its main page. */
export interface ExhibitPlaceProblem {
  readonly exhibitId: string;
  readonly pageId: string;
  readonly code: "standard_page" | "exhibit_too_deep" | "touch_address";
  readonly message: string;
}

/** Whether `address` is under the page at `parent`. */
export function isUnderPage(address: string, parent: string): boolean {
  return parent === HOME_PAGE_ADDRESS
    ? address !== HOME_PAGE_ADDRESS
    : address.startsWith(`${parent}/`);
}

/** What an exhibit's touch screen is at, under its main page (T-207q): no page of an exhibit's can be. */
export const TOUCH_SEGMENT = "touch";
const isTouch = (address: string, cover: string): boolean =>
  address === `${cover}/${TOUCH_SEGMENT}` || address.startsWith(`${cover}/${TOUCH_SEGMENT}/`);

const isStandard = (address: string): boolean =>
  address === HOME_PAGE_ADDRESS || keptPageAt(address) !== undefined;

/** The address with a number on it: `/a/depot` is `/a/depot-2`. */
const numbered = (address: string, n: number): string => {
  if (n < 2) return address;
  const end = `-${String(n)}`;
  // Its longest form still fits, and never ends in two hyphens.
  return `${address.slice(0, MAX_PAGE_ADDRESS - end.length).replace(/-+$/, "")}${end}`;
};

/**
 * The pages of these exhibits that have to move, each with its new address.
 * `addresses`: every page of theirs as it would be; `taken`: addresses that
 * other pages have; `settled`: the pages that were in the same exhibit
 * already, so a standard page among them stays as it is.
 */
export function placeExhibitPages(
  exhibits: readonly ExhibitToPlace[],
  addresses: ReadonlyMap<string, string>,
  taken: ReadonlySet<string>,
  settled: ReadonlySet<string>,
): {
  readonly moves: ReadonlyMap<string, string>;
  readonly problems: readonly ExhibitPlaceProblem[];
} {
  const moves = new Map<string, string>();
  const problems: ExhibitPlaceProblem[] = [];
  const asked: (readonly [string, string])[] = [];
  for (const exhibit of exhibits) {
    const say = (pageId: string, code: ExhibitPlaceProblem["code"], message: string) =>
      problems.push({ exhibitId: exhibit.id, pageId, code, message });
    const cover = addresses.get(exhibit.coverPageId);
    if (cover === undefined) continue;
    if (isStandard(cover) && !settled.has(exhibit.coverPageId)) {
      say(
        exhibit.coverPageId,
        "standard_page",
        "A standard page belongs to the site, so it can't be an exhibit's main page. Choose or make another page.",
      );
      continue;
    }
    for (const id of exhibit.pageIds) {
      const now = addresses.get(id);
      if (now === undefined) continue;
      if (isStandard(now)) {
        if (!settled.has(id)) {
          say(
            id,
            "standard_page",
            "A standard page belongs to the site, so it can't be in an exhibit.",
          );
        }
        continue;
      }
      const touch = () => {
        say(
          id,
          "touch_address",
          `${cover}/${TOUCH_SEGMENT} is where the touch screen of "${exhibit.title}" is, so no page can be there. Give this page another address.`,
        );
      };
      if (isUnderPage(now, cover)) {
        if (isTouch(now, cover)) touch();
        continue;
      }
      const was = exhibit.coverWas;
      const rest =
        was !== undefined && was !== HOME_PAGE_ADDRESS && isUnderPage(now, was)
          ? now.slice(was.length + 1)
          : now.slice(now.lastIndexOf("/") + 1);
      const wanted = `${cover}/${rest}`;
      if (isTouch(wanted, cover)) {
        touch();
        continue;
      }
      if (!addressOk(wanted)) {
        say(
          id,
          "exhibit_too_deep",
          `The pages of "${exhibit.title}" go under its main page, and ${wanted} is too long: an address has at most ${String(MAX_PAGE_SEGMENTS)} parts and ${String(MAX_PAGE_ADDRESS)} characters. Give the main page or this one a shorter address.`,
        );
        continue;
      }
      asked.push([id, wanted]);
    }
  }
  // Those that stay keep their addresses; two that would share one are told apart by a number.
  const moving = new Set(asked.map(([id]) => id));
  const used = new Set(taken);
  for (const [id, address] of addresses) if (!moving.has(id)) used.add(address);
  for (const [id, wanted] of asked) {
    let n = 1;
    while (used.has(numbered(wanted, n))) n += 1;
    const address = numbered(wanted, n);
    used.add(address);
    moves.set(id, address);
  }
  return { moves, problems };
}
