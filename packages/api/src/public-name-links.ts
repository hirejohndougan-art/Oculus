/**
 * Names in an exhibit's text that lead to their records (S-2450; John,
 * 2026-12-27: "if I say James Park in one of the paragraphs … can we have it
 * to where if you hover over that, it brings up that preview about him?").
 *
 * The people, groups and places published on the site are looked for by name
 * in the words of an exhibit's page, and the first mention of each becomes a
 * link, as if staff had linked it by hand (which they still can, and which
 * comes first). A name is only used when it can be nobody else's: two words
 * or more, spelled and capitalised as in the record, and one record's alone.
 * Words already in a link, and headings, are left alone. Whether a record
 * may be shown is asked of the public reader by the caller, for each found.
 *
 * Loaded the first time an exhibit's page is drawn, never at start-up.
 */
import type { BlueprintPage, PageElement } from "@oculus/core/blueprint";

/** A published person, group or place as the catalog names it. */
export interface NamedRecord {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly agentType: string | null;
}

/** The most names linked on one page: past that, the text is a list of links. */
export const MAX_NAME_LINKS = 40;

interface Run {
  readonly text: string;
  readonly link?: unknown;
}
type RichBlock =
  | { readonly type: "paragraph"; readonly runs: readonly Run[] }
  | { readonly type: "list"; readonly items: readonly (readonly Run[])[] };

/** The ways a record's name is written in a sentence: none that could be a common word. */
export function namesOf({ kind, title, agentType }: NamedRecord): readonly string[] {
  // "Dunbar High School (Dickinson, Tex.)", "Parke, James Morton, 1866-1934".
  const bare = title
    .replace(/\s*\([^()]*\)\s*$/, "")
    .replace(
      /,?\s*(?:(?:active|approximately|born|died|b\.|d\.|ca\.|fl\.)\s*)?\d{4}\??(?:\s*-\s*(?:\d{4}\??)?)?\.?$/i,
      "",
    )
    .trim();
  const names = new Set<string>();
  const inverted = /^([^,]+),\s*([^,]+)$/.exec(bare);
  if (kind === "agent" && (agentType === "person" || agentType === null) && inverted !== null) {
    const [, last = "", given = ""] = inverted;
    names.add(`${given.trim()} ${last.trim()}`);
    const [first = ""] = given.trim().split(/\s+/);
    if (/^\p{Lu}\p{L}{2,}/u.test(first)) names.add(`${first} ${last.trim()}`);
  } else if (!bare.includes(",")) names.add(bare);
  return [...names].filter((n) => /^\p{Lu}/u.test(n) && /\s\p{L}/u.test(n) && n.length <= 120);
}

/** Each way a record is written, and the record: only where it is one record's alone. */
export function nameIndex(records: readonly NamedRecord[]): ReadonlyMap<string, string> {
  const index = new Map<string, string | undefined>();
  for (const record of records) {
    for (const name of namesOf(record)) {
      const known = index.has(name) ? index.get(name) : record.id;
      index.set(name, known === record.id ? record.id : undefined);
    }
  }
  return new Map(
    [...index].flatMap(([name, id]) => (id === undefined ? [] : [[name, id] as const])),
  );
}

const LETTER = /[\p{L}\p{N}]/u;

/** The next name in `text` from `from`: the earliest, and the longest of those that start there. */
function nextName(
  text: string,
  from: number,
  byFirst: ReadonlyMap<string, readonly string[]>,
  taken: (name: string) => boolean,
): { readonly at: number; readonly name: string } | undefined {
  const word = /[\p{L}\p{N}][\p{L}\p{N}.'’-]*/gu;
  word.lastIndex = from;
  for (let m = word.exec(text); m !== null; m = word.exec(text)) {
    for (const name of byFirst.get(m[0]) ?? []) {
      if (taken(name) || !text.startsWith(name, m.index)) continue;
      if (LETTER.test(text[m.index + name.length] ?? " ")) continue;
      return { at: m.index, name };
    }
  }
  return undefined;
}

/** The texts of a page's elements, each handed to `change`. */
function withTexts(
  elements: readonly PageElement[],
  change: (blocks: readonly RichBlock[]) => readonly RichBlock[],
): readonly PageElement[] {
  return elements.map((element) => {
    if (element.elType !== "widget") {
      return { ...element, elements: withTexts(element.elements, change) } as PageElement;
    }
    const editor: unknown = element.settings.editor;
    if (element.widgetType !== "text-editor" || !Array.isArray(editor)) return element;
    const settings = { ...element.settings, editor: change(editor as readonly RichBlock[]) };
    return { ...element, settings };
  });
}

const runsOf = (blocks: readonly RichBlock[]): readonly Run[] =>
  blocks.flatMap((b) => (b.type === "paragraph" ? b.runs : b.items.flat()));

/** The records a page's text names, in reading order: what the caller asks the public reader about. */
export function namedOn(
  page: BlueprintPage,
  index: ReadonlyMap<string, string>,
): readonly string[] {
  const found = new Set<string>();
  link(page, index, (id) => {
    found.add(id);
    return true;
  });
  return [...found];
}

/** The page with the first mention of each named record that `may` be shown made a link to it. */
export function linkNames(
  page: BlueprintPage,
  index: ReadonlyMap<string, string>,
  may: ReadonlySet<string>,
): BlueprintPage {
  return link(page, index, (id) => may.has(id));
}

function link(
  page: BlueprintPage,
  index: ReadonlyMap<string, string>,
  may: (id: string) => boolean,
): BlueprintPage {
  const byFirst = new Map<string, string[]>();
  for (const name of index.keys()) {
    const first = /^[\p{L}\p{N}][\p{L}\p{N}.'’-]*/u.exec(name)?.[0];
    if (first === undefined) continue;
    byFirst.set(
      first,
      [...(byFirst.get(first) ?? []), name].sort((a, b) => b.length - a.length),
    );
  }
  // Linked by hand anywhere on the page: never linked again.
  const done = new Set<string>();
  withTexts(page.elements, (blocks) => {
    for (const { link: to } of runsOf(blocks)) {
      const id = (to as { readonly recordId?: unknown } | undefined)?.recordId;
      if (typeof id === "string") done.add(id);
    }
    return blocks;
  });
  let made = 0;
  const taken = (name: string) => {
    const id = index.get(name);
    return id === undefined || done.has(id) || made >= MAX_NAME_LINKS;
  };
  const linked = (runs: readonly Run[]): readonly Run[] =>
    runs.flatMap((run) => {
      if (run.link !== undefined) return [run];
      const out: Run[] = [];
      let at = 0;
      for (;;) {
        const next = nextName(run.text, at, byFirst, taken);
        if (next === undefined) break;
        const id = index.get(next.name) ?? "";
        done.add(id);
        if (!may(id)) continue;
        made += 1;
        if (next.at > at) out.push({ ...run, text: run.text.slice(at, next.at) });
        out.push({ ...run, text: next.name, link: { type: "record", recordId: id } });
        at = next.at + next.name.length;
      }
      return [...out, ...(at < run.text.length ? [{ ...run, text: run.text.slice(at) }] : [])];
    });
  const elements = withTexts(page.elements, (blocks) =>
    blocks.map((b) =>
      b.type === "paragraph"
        ? { ...b, runs: linked(b.runs) }
        : { ...b, items: b.items.map((item) => linked(item)) },
    ),
  );
  return { ...page, elements: elements as BlueprintPage["elements"] };
}
