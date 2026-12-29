/**
 * How a site arranged the pages Oculus draws itself (T-205f, T-205g,
 * D-1100): `{ item: [entry, …], home: […], … }`, each entry one of
 *
 * - `{ part, words?, off? }`: one of the page's own parts (page-part-list.ts),
 *   where it now goes. `words` is its new wording. `off: true` leaves out a
 *   part that isn't locked;
 * - `{ block }`: something the site added: a heading, text, or a list of links
 *   (words only on the password and restricted pages, and no link to a record
 *   on the page-not-found page: none of the three names a record);
 * - `{ block, beside? }` for a picture of the site's own media (S-1120,
 *   D-1148): on a line of its own, or on the `left` or `right` of what comes
 *   next. Never on the password and restricted pages, whose visitors the
 *   site's files are closed to.
 *
 * It is kept with the header and footer (`SiteHeaderFooter.pageParts`),
 * which every page already reads, so it is drafted and published with them
 * and a site that arranged nothing costs nothing. A page left out is drawn as
 * it always was.
 *
 * **Reading is forgiving, saving is not.** A part this version of Oculus has
 * and a stored list doesn't is put back at its usual place, so an update
 * that adds a part never makes a stored list unreadable. A save that leaves
 * one out is refused by `leftOutParts`, which the service asks, so nobody
 * loses a locked part, or any other, by accident. Pure.
 */
import { isPlainObject, issue, type Issue } from "./issues.js";
import {
  CLOSED_PAGE_KEYS,
  MAX_ADDED_BLOCKS,
  PAGE_PARTS,
  isArrangedPageKey,
  type ArrangedPageKey,
  type PagePart,
} from "./page-part-list.js";
import { STANDARD_PAGES } from "./site-page-parts.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";
import type { PageBlock } from "./site-pages.js";

export type AddedBlock = Extract<
  PageBlock,
  { readonly type: "heading" | "text" | "links" | "media" }
>;

/** The sides of the next element a picture may be on. */
export const PICTURE_SIDES = Object.freeze(["left", "right"] as const);
export type PictureSide = (typeof PICTURE_SIDES)[number];

export interface PartEntry {
  readonly part: string;
  readonly words?: string;
  readonly off?: true;
}
export interface AddedEntry {
  readonly block: AddedBlock;
  /** Only with a picture: left out, it has a line of its own. */
  readonly beside?: PictureSide;
}
export type PageEntry = PartEntry | AddedEntry;
export type PageParts = Readonly<Partial<Record<ArrangedPageKey, readonly PageEntry[]>>>;

type Path = (string | number)[];
type CheckBlock = (value: unknown, path: Path, issues: Issue[]) => PageBlock | undefined;

const pageName = (key: string): string => STANDARD_PAGES.find((p) => p.key === key)?.name ?? key;

const partsOf = (key: ArrangedPageKey): readonly PagePart[] => PAGE_PARTS[key];

/** The page's parts a list doesn't have, each put after the part it usually follows. */
function withEveryPart(key: ArrangedPageKey, entries: readonly PageEntry[]): readonly PageEntry[] {
  const out = [...entries];
  const at = (part: string) => out.findIndex((e) => "part" in e && e.part === part);
  partsOf(key).forEach(({ key: part }, i, all) => {
    if (at(part) >= 0) return;
    const before = all[i - 1];
    out.splice(before === undefined ? 0 : at(before.key) + 1, 0, Object.freeze({ part }));
  });
  return Object.freeze(out);
}

const isSide = (value: unknown): value is PictureSide =>
  (PICTURE_SIDES as readonly unknown[]).includes(value);

function checkEntry(
  value: unknown,
  key: ArrangedPageKey,
  path: Path,
  issues: Issue[],
  checkBlock: CheckBlock,
): PageEntry | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "Each part of a page is { part } or { block }."));
    return undefined;
  }
  if (value.block !== undefined) {
    const type = isPlainObject(value.block) ? value.block.type : undefined;
    const closed = CLOSED_PAGE_KEYS.has(key);
    onlyKeys(value, type === "media" ? ["block", "beside"] : ["block"], path, issues);
    if (
      type !== "heading" &&
      type !== "text" &&
      ((type !== "links" && type !== "media") || closed)
    ) {
      issues.push(
        issue(
          [...path, "block", "type"],
          "not_here",
          closed
            ? `The page "${pageName(key)}" is seen by people the site is closed to, so only headings and text can be added to it.`
            : "Headings, text, pictures and lists of links can be added to this page.",
        ),
      );
      return undefined;
    }
    if (type === "media" && isPlainObject(value.block) && (value.block.mediaId ?? "") === "") {
      issues.push(
        issue([...path, "block", "mediaId"], "invalid_media", "Choose one of the site's pictures."),
      );
      return undefined;
    }
    const block = checkBlock(value.block, [...path, "block"], issues);
    if (
      key === "not_found" &&
      block?.type === "links" &&
      block.items.some((i) => i.link.type === "record")
    ) {
      issues.push(
        issue(
          [...path, "block", "items"],
          "not_here",
          `The page "${pageName(key)}" never names a record, so its links go to pages, searches and web addresses.`,
        ),
      );
      return undefined;
    }
    const beside = value.beside;
    if (type === "media" && beside !== undefined && !isSide(beside)) {
      issues.push(
        issue([...path, "beside"], "not_a_choice", '"beside" is left, right or left out.'),
      );
      return undefined;
    }
    return block === undefined
      ? undefined
      : Object.freeze({
          block: block as AddedBlock,
          ...(type === "media" && isSide(beside) ? { beside } : {}),
        });
  }
  onlyKeys(value, ["part", "words", "off"], path, issues);
  const part = partsOf(key).find((p) => p.key === value.part);
  if (part === undefined) {
    issues.push(
      issue(
        [...path, "part"],
        "unknown_part",
        `The page "${pageName(key)}" has these parts: ${partsOf(key)
          .map((p) => p.key)
          .join(", ")}.`,
      ),
    );
    return undefined;
  }
  if (value.off !== undefined && value.off !== false && value.off !== true) {
    issues.push(issue([...path, "off"], "not_a_choice", '"off" is true or left out.'));
    return undefined;
  }
  if (value.off === true && part.locked === true) {
    issues.push(lockedIssue(path, part.key, key));
    return undefined;
  }
  let words: string | undefined;
  if (value.words !== undefined) {
    if (part.words === undefined) {
      issues.push(
        issue([...path, "words"], "no_words", `Oculus fills in "${part.key}", so it has no words.`),
      );
      return undefined;
    }
    words = checkPlainText(value.words, part.words, [...path, "words"], issues, "The wording");
    if (words === undefined) return undefined;
    if (part.site === true && !words.includes("{site}")) {
      issues.push(
        issue(
          [...path, "words"],
          "site_name_missing",
          `Keep {site} in the wording: it stands for the site's name, which the page "${pageName(key)}" always shows.`,
        ),
      );
      return undefined;
    }
  }
  return Object.freeze({
    part: part.key,
    ...(words === undefined ? {} : { words }),
    ...(value.off === true ? { off: true as const } : {}),
  });
}

function lockedIssue(path: Path, part: string, key: string): Issue {
  return issue(
    path,
    "locked_element",
    `"${part}" always stays on the page "${pageName(key)}". You can move it, but not remove it.`,
  );
}

/** A site's arranged pages, checked; undefined for none. Problems are added at `path`. */
export function checkPageParts(
  value: unknown,
  path: Path,
  issues: Issue[],
  checkBlock: CheckBlock,
): PageParts | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "The arranged pages are { item, home, … }."));
    return undefined;
  }
  const out: Partial<Record<ArrangedPageKey, readonly PageEntry[]>> = {};
  for (const key of Object.keys(value)) {
    const list = value[key];
    if (!isArrangedPageKey(key)) {
      issues.push(
        issue(
          [...path, key],
          "unknown_page",
          `The pages with parts to arrange are: ${Object.keys(PAGE_PARTS).join(", ")}.`,
        ),
      );
      continue;
    }
    if (list === null) continue;
    if (!Array.isArray(list) || list.length > partsOf(key).length + MAX_ADDED_BLOCKS) {
      issues.push(
        issue(
          [...path, key],
          "invalid_parts",
          `A page is a list of its parts, with at most ${String(MAX_ADDED_BLOCKS)} added.`,
        ),
      );
      continue;
    }
    const entries: PageEntry[] = [];
    const seen = new Set<string>();
    list.forEach((item: unknown, i) => {
      const entry = checkEntry(item, key, [...path, key, i], issues, checkBlock);
      if (entry === undefined) return;
      if ("part" in entry) {
        if (seen.has(entry.part)) {
          issues.push(
            issue([...path, key, i], "part_twice", `"${entry.part}" is on the page once.`),
          );
          return;
        }
        seen.add(entry.part);
      }
      entries.push(entry);
    });
    out[key] = withEveryPart(key, entries);
  }
  return Object.keys(out).length === 0 ? undefined : Object.freeze(out);
}

/** The site's own images the arranged pages show (S-1120), each with where it is. */
export function partPictures(value: {
  readonly pageParts?: PageParts;
}): readonly { readonly path: readonly (string | number)[]; readonly mediaId: string }[] {
  return Object.entries(value.pageParts ?? {}).flatMap(([key, entries]) =>
    entries.flatMap((entry, i) =>
      "block" in entry && entry.block.type === "media"
        ? [{ path: ["pageParts", key, i, "block", "mediaId"], mediaId: entry.block.mediaId }]
        : [],
    ),
  );
}

/**
 * The parts a list being saved left out, as reasons to refuse it: a locked
 * one always stays, and any other is left out by saying so. For a document
 * not yet checked, so anything odd in it is left for the check.
 */
export function leftOutParts(value: unknown, path: Path): readonly Issue[] {
  if (!isPlainObject(value)) return [];
  return Object.keys(value).flatMap((key) => {
    const list = value[key];
    if (!isArrangedPageKey(key) || !Array.isArray(list)) return [];
    const has = new Set(list.map((e: unknown) => (isPlainObject(e) ? e.part : undefined)));
    return (
      partsOf(key)
        // One that draws nothing any more isn't offered, so no list has to name it (S-1921).
        .filter((p) => !has.has(p.key) && p.retired !== true)
        .map((p) =>
          p.locked === true
            ? lockedIssue([...path, key], p.key, key)
            : issue(
                [...path, key],
                "part_left_out",
                `"${p.key}" isn't in the list for the page "${pageName(key)}". To leave it off the page, list it with off: true.`,
              ),
        )
    );
  });
}
