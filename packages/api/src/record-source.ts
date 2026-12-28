/**
 * What an item from the archive says of itself where it is put on a page
 * (S-2750; John, 2026-12-27: "it needs to automatically add the sources when
 * you add from the oculus archives"): a caption from its title and date, the
 * line under it naming the site and its donor or collection, and its entry
 * in the page's sources. Only from its public output, so a donor or a
 * collection is named here only when visitors see it on the item's own page.
 */
import type { PublicOutput } from "@oculus/core";
import { dateWords, pt } from "./public-words.js";

export interface RecordSource {
  readonly caption: string;
  readonly source: string;
  readonly entry: string;
}

/** The longest donor's or collection's name that is a name, not a history. */
const MAX_NAME = 120;
/** The most a page keeps of any of the three. */
const MAX_WORDS = 500;

const oneLine = (text: string | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();
const clipped = (text: string): string =>
  text.length <= MAX_WORDS ? text : `${text.slice(0, MAX_WORDS - 1).trimEnd()}\u2026`;

export function recordSource(
  output: Pick<PublicOutput, "dublinCore">,
  siteName: string,
  language: string | undefined,
): RecordSource {
  const dc = output.dublinCore as Readonly<Record<string, readonly string[] | undefined>>;
  const title = oneLine(dc.title?.[0]) || pt(language, "public.embed.untitled");
  const raw = oneLine(dc.date?.[0] ?? dc.created?.[0]);
  const date = raw === "" ? "" : dateWords(raw, language);
  // A title often ends with its year already.
  const years = raw.match(/\d{4}/g) ?? [];
  const said = years.length > 0 && years.every((year) => title.includes(year));
  const caption = date === "" || said ? title : `${title}, ${date}`;
  const name = (values: readonly string[] | undefined) =>
    (values ?? [])
      .map(oneLine)
      .find((v) => v !== "" && v.length <= MAX_NAME && !/^https?:/i.test(v));
  // Its donor when that is public, else the collection it is filed in.
  const more = name(dc.provenance) ?? name(dc.isPartOf);
  const from = [oneLine(siteName), more].filter((v) => v !== undefined && v !== "").join(", ");
  const ended = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
  return Object.freeze({
    caption: clipped(caption),
    source: from === "" ? "" : clipped(pt(language, "public.picture.source", { from })),
    entry: clipped([caption, from].filter(Boolean).map(ended).join(" ")),
  });
}
