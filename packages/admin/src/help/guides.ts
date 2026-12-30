/**
 * The guides (docs/guide) as Oculus's own help (S-3320): each guide is a
 * book, and each of its sections a topic. A small reader for the Markdown
 * the guides use, whose result is drawn as text by GuideText.tsx, never as
 * HTML; and what the help screen makes of the topics: the index and search.
 */

export type Inline =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "code"; readonly text: string }
  | { readonly type: "strong"; readonly inside: readonly Inline[] }
  | { readonly type: "em"; readonly inside: readonly Inline[] }
  | { readonly type: "link"; readonly href: string; readonly inside: readonly Inline[] };

export type Block =
  | { readonly type: "heading"; readonly id: string; readonly inside: readonly Inline[] }
  | { readonly type: "paragraph"; readonly inside: readonly Inline[] }
  | { readonly type: "code"; readonly text: string }
  | {
      readonly type: "list";
      /** A numbered list's first number; undefined for one with bullets. */
      readonly start: number | undefined;
      readonly items: readonly (readonly Block[])[];
    }
  | {
      readonly type: "table";
      readonly head: readonly (readonly Inline[])[];
      readonly rows: readonly (readonly (readonly Inline[])[])[];
    };

export interface Topic {
  /** `staff/collections-care#rooms-shelves-and-boxes`; the guide's own start has no `#`. */
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly Block[];
  /** Its words, plain, for the search. */
  readonly words: string;
}

export interface Guide {
  /** `staff/collections-care`. */
  readonly id: string;
  readonly title: string;
  readonly topics: readonly Topic[];
}

/** A heading's address in its page, as GitHub makes it, so the guides' own links work. */
export function slugOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, "")
    .replaceAll(" ", "-");
}

const INLINE =
  /`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|\[((?:[^[\]]|\[[^\]]*\])+)\]\(([^)\s]+)\)/u;

export function readInline(text: string): readonly Inline[] {
  const out: Inline[] = [];
  let rest = text;
  for (;;) {
    const m = INLINE.exec(rest);
    if (m === null) break;
    if (m.index > 0) out.push({ type: "text", text: rest.slice(0, m.index) });
    const [whole, code, strong, em, label, href] = m;
    if (code !== undefined) out.push({ type: "code", text: code });
    else if (strong !== undefined) out.push({ type: "strong", inside: readInline(strong) });
    else if (em !== undefined) out.push({ type: "em", inside: readInline(em) });
    else if (label !== undefined && href !== undefined)
      out.push({ type: "link", href, inside: readInline(label) });
    rest = rest.slice(m.index + whole.length);
  }
  if (rest !== "") out.push({ type: "text", text: rest });
  return out;
}

export function plainText(inside: readonly Inline[]): string {
  return inside
    .map((i) => (i.type === "text" || i.type === "code" ? i.text : plainText(i.inside)))
    .join("");
}

const FENCE = /^\s*```/u;
const HEADING = /^(#{1,6})\s+(.+?)\s*$/u;
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/u;
const RULE = /^\s*\|?[\s:|-]+\|[\s:|-]*$/u;

const cellsOf = (line: string): readonly (readonly Inline[])[] =>
  line
    .trim()
    .replace(/^\||\|$/gu, "")
    .split("|")
    .map((cell) => readInline(cell.trim()));

export function readBlocks(lines: readonly string[]): readonly Block[] {
  const out: Block[] = [];
  let at = 0;
  const line = () => lines[at] ?? "";
  while (at < lines.length) {
    if (line().trim() === "") {
      at += 1;
      continue;
    }
    if (FENCE.test(line())) {
      const indent = /^\s*/u.exec(line())?.[0].length ?? 0;
      const code: string[] = [];
      at += 1;
      while (at < lines.length && !FENCE.test(line())) {
        code.push(line().slice(Math.min(indent, /^\s*/u.exec(line())?.[0].length ?? 0)));
        at += 1;
      }
      at += 1;
      out.push({ type: "code", text: code.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line());
    if (heading !== null) {
      const words = readInline(heading[2] ?? "");
      out.push({ type: "heading", id: slugOf(plainText(words)), inside: words });
      at += 1;
      continue;
    }
    if (line().trim().startsWith("|") && RULE.test(lines[at + 1] ?? "")) {
      const head = cellsOf(line());
      const rows: (readonly (readonly Inline[])[])[] = [];
      at += 2;
      while (at < lines.length && line().trim().startsWith("|")) {
        rows.push(cellsOf(line()));
        at += 1;
      }
      out.push({ type: "table", head, rows });
      continue;
    }
    const first = ITEM.exec(line());
    if (first !== null) {
      const numbered = /\d/u.test(first[2] ?? "");
      const indent = first[1]?.length ?? 0;
      const items: (readonly Block[])[] = [];
      while (at < lines.length) {
        const item = ITEM.exec(line());
        if (item === null || item[1]?.length !== indent || /\d/u.test(item[2] ?? "") !== numbered) {
          break;
        }
        // The item's own lines: what is further in than its mark, blank lines between them too.
        const own = [item[3] ?? ""];
        at += 1;
        while (at < lines.length) {
          const inner = /^\s*/u.exec(line())?.[0].length ?? 0;
          if (line().trim() !== "" && inner <= indent) break;
          if (line().trim() === "") {
            const next = lines.slice(at).find((l) => l.trim() !== "");
            if (next === undefined || (/^\s*/u.exec(next)?.[0].length ?? 0) <= indent) break;
          }
          own.push(line().slice(Math.min(inner, indent + (item[2]?.length ?? 1) + 1)));
          at += 1;
        }
        items.push(readBlocks(own));
        // A blank line between two items of one list.
        const gap = at;
        while (at < lines.length && line().trim() === "") at += 1;
        const again = ITEM.exec(line());
        if (again?.[1]?.length !== indent) at = gap;
      }
      out.push({
        type: "list",
        start: numbered ? Number.parseInt(first[2] ?? "1", 10) : undefined,
        items,
      });
      continue;
    }
    const words: string[] = [];
    while (
      at < lines.length &&
      line().trim() !== "" &&
      !FENCE.test(line()) &&
      !HEADING.test(line()) &&
      (words.length === 0 || !ITEM.test(line()))
    ) {
      words.push(line().trim());
      at += 1;
    }
    out.push({ type: "paragraph", inside: readInline(words.join(" ")) });
  }
  return out;
}

function wordsOf(blocks: readonly Block[]): string {
  return blocks
    .map((b) => {
      if (b.type === "code") return b.text;
      if (b.type === "list") return b.items.map(wordsOf).join(" ");
      if (b.type === "table")
        return [b.head, ...b.rows].map((r) => r.map(plainText).join(" ")).join(" ");
      return plainText(b.inside);
    })
    .join(" ");
}

/** One guide's Markdown as a book of topics: its start, then a topic for each `##`. */
export function readGuide(id: string, markdown: string): Guide {
  const lines = markdown.replace(/<!--[\s\S]*?-->/gu, "").split(/\r?\n/u);
  let title = id;
  const parts: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  let fenced = false;
  for (const line of lines) {
    if (FENCE.test(line)) fenced = !fenced;
    const heading = fenced ? null : HEADING.exec(line);
    const words = plainText(readInline(heading?.[2] ?? ""));
    if (heading?.[1] === "#") title = words;
    else if (heading?.[1] === "##") parts.push({ title: words, lines: [] });
    else parts.at(-1)?.lines.push(line);
  }
  const topics: Topic[] = [];
  const taken = new Set<string>();
  for (const part of parts) {
    const blocks = readBlocks(part.lines);
    if (part.title === null) {
      if (blocks.length > 0) topics.push({ id, title, blocks, words: wordsOf(blocks) });
      continue;
    }
    let slug = slugOf(part.title);
    for (let n = 1; taken.has(slug); n += 1) slug = `${slugOf(part.title)}-${String(n)}`;
    taken.add(slug);
    topics.push({ id: `${id}#${slug}`, title: part.title, blocks, words: wordsOf(blocks) });
  }
  return { id, title, topics };
}

/**
 * The guides of one folder, in the order its README lists them, any it
 * leaves out after those. The README itself is the list, so it isn't a guide.
 */
export function readGuides(folder: string, files: Readonly<Record<string, string>>): Guide[] {
  const byName = new Map(
    Object.entries(files).map(([path, text]) => [path.replace(/^.*\/|\.md$/gu, ""), text]),
  );
  const listed = [...(byName.get("README") ?? "").matchAll(/\]\(([a-z0-9-]+)\.md\)/gu)].map(
    ([, name]) => name ?? "",
  );
  byName.delete("README");
  const order = [...new Set([...listed, ...[...byName.keys()].sort()])];
  return order.flatMap((name) => {
    const text = byName.get(name);
    return text === undefined ? [] : [readGuide(`${folder}/${name}`, text)];
  });
}

/** A guide's name without what follows its colon: "Collections". */
export const shortTitle = (guide: Guide): string => guide.title.split(":")[0] ?? guide.title;

export interface Found {
  readonly guide: Guide;
  readonly topic: Topic;
}

export function findTopic(guides: readonly Guide[], id: string): Found | undefined {
  for (const guide of guides) {
    for (const topic of guide.topics) if (topic.id === id) return { guide, topic };
  }
  // A guide with nothing before its first section, or a link to a part of a topic.
  const [book, part] = id.split("#");
  const guide = guides.find((g) => g.id === book);
  if (guide === undefined) return undefined;
  const topic =
    guide.topics.find(
      (t) => part !== undefined && t.blocks.some((b) => b.type === "heading" && b.id === part),
    ) ?? guide.topics[0];
  return topic === undefined ? undefined : { guide, topic };
}

/** Where a link in a guide leads: another topic, or an address outside help. */
export function linkTarget(
  from: string,
  href: string,
): { readonly topic: string } | { readonly url: string } | undefined {
  if (/^https?:\/\//u.test(href)) return { url: href };
  if (/^[a-z][a-z0-9+.-]*:/iu.test(href)) return undefined;
  const [path = "", part] = href.split("#");
  const steps = `docs/guide/${from.split("#")[0] ?? ""}`.split("/");
  if (path !== "") {
    steps.pop();
    for (const step of path.split("/")) {
      if (step === "..") steps.pop();
      else if (step !== ".") steps.push(step);
    }
  }
  const file = steps.join("/");
  const guide = /^docs\/guide\/((?:staff|admin)\/[a-z0-9-]+)(?:\.md)?$/u.exec(file)?.[1];
  if (guide !== undefined) return { topic: part === undefined ? guide : `${guide}#${part}` };
  return { url: `https://github.com/hirejohndougan-art/Oculus/blob/main/${file}` };
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export interface Hit extends Found {
  /** Some of the topic's words around the first match. */
  readonly around: string;
}

/** The topics with every word typed, those whose names have them first, then by how often. */
export function searchTopics(guides: readonly Guide[], text: string): readonly Hit[] {
  const words = fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
  if (words.length === 0) return [];
  const hits: { hit: Hit; score: number }[] = [];
  for (const guide of guides) {
    for (const topic of guide.topics) {
      const title = fold(`${topic.title} ${guide.title}`);
      const body = fold(topic.words);
      if (!words.every((w) => title.includes(w) || body.includes(w))) continue;
      const own = fold(topic.title);
      const score = words.reduce(
        (sum, w) => sum + (own.includes(w) ? 100 : 0) + Math.min(20, body.split(w).length - 1),
        0,
      );
      const first = words.map((w) => body.indexOf(w)).filter((i) => i >= 0);
      const from = Math.max(0, topic.words.lastIndexOf(" ", Math.min(...first, 1e9) - 40) + 1);
      const start = first.length === 0 ? 0 : from;
      const cut = topic.words.slice(start, start + 130);
      const around = `${start > 0 ? "…" : ""}${cut.length < 130 ? cut : `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))}…`}`;
      hits.push({ hit: { guide, topic, around }, score });
    }
  }
  return hits.sort((a, b) => b.score - a.score).map((h) => h.hit);
}

export interface Subject extends Found {
  readonly name: string;
}

/** The index: every section and part of the guides, and what their lists name in bold, A to Z. */
export function subjects(guides: readonly Guide[]): readonly Subject[] {
  const found = new Map<string, Subject>();
  const add = (text: string, guide: Guide, topic: Topic) => {
    const name = text.replace(/^[\s“"]+|[\s:.,;”"]+$/gu, "");
    if (name.length < 3 || name.length > 44) return;
    const key = `${fold(name)} ${topic.id}`;
    if (!found.has(key)) {
      found.set(key, { name: `${name.charAt(0).toUpperCase()}${name.slice(1)}`, guide, topic });
    }
  };
  const look = (blocks: readonly Block[], guide: Guide, topic: Topic) => {
    for (const b of blocks) {
      if (b.type === "heading") add(plainText(b.inside), guide, topic);
      if (b.type !== "list") continue;
      for (const item of b.items) {
        const [first] = item;
        const lead = first?.type === "paragraph" ? first.inside[0] : undefined;
        if (b.start === undefined && lead?.type === "strong")
          add(plainText(lead.inside), guide, topic);
        look(item, guide, topic);
      }
    }
  };
  for (const guide of guides) {
    for (const topic of guide.topics) {
      add(topic.title, guide, topic);
      look(topic.blocks, guide, topic);
    }
  }
  return [...found.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name, "en") || a.guide.title.localeCompare(b.guide.title, "en"),
  );
}
