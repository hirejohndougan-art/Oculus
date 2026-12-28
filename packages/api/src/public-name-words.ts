/**
 * How a name's page and its line in a list say a public title (S-2900,
 * S-2910): "Parke, James Morton, 1866-1934" is a heading in a catalog's
 * order, with the years of a life in it. Words only: no title is changed.
 */
import { pt } from "./public-words.js";

export interface NameWords {
  /** The title without its years. */
  readonly name: string;
  /** Its years as written: "1866-1934", "1907-", "born 1920". */
  readonly years?: { readonly from?: string; readonly to?: string };
}

const YEAR = String.raw`(?:ca\. |circa |approximately |active )?\d{4}\??`;
const YEARS = new RegExp(
  String.raw`^(.+?),? (?:\((${YEAR})?\s*[-–]\s*(${YEAR})?\)|(${YEAR})?\s*[-–]\s*(${YEAR})?|(?:b\.|born) (${YEAR})|(?:d\.|died) (${YEAR}))$`,
  "i",
);

/** A title's name and the years at its end, when it has some. */
export function nameWords(title: string): NameWords {
  const m = YEARS.exec(title);
  if (m === null) return { name: title };
  const from = m[2] ?? m[4] ?? m[6];
  const to = m[3] ?? m[5] ?? m[7];
  const name = (m[1] ?? "").replace(/,\s*$/, "").trim();
  if (name === "" || (from === undefined && to === undefined)) return { name: title };
  return {
    name,
    years: { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) },
  };
}

/** "1866 to 1934", "Born 1907" or "Died 1934"; "" when there are none. */
export function yearsWords(years: NameWords["years"], language?: string): string {
  if (years === undefined) return "";
  const { from, to } = years;
  if (from !== undefined && to !== undefined)
    return pt(language, "public.names.years", { from, to });
  return from !== undefined
    ? pt(language, "public.names.born", { year: from })
    : pt(language, "public.names.died", { year: to ?? "" });
}

/** What follows a name ("Jr.") and what goes before it ("Mrs."), as a heading writes them after a comma. */
const AFTER = /^(?:jr\.?|sr\.?|ii|iii|iv|v|esq\.?|m\.? ?d\.?|ph\.? ?d\.?|d\.? ?d\.? ?s\.?)$/i;
const BEFORE =
  /^(?:mrs?|miss|ms|dr|rev|fr|father|sister|sr|brother|judge|capt|captain|col|colonel|gen|general|maj|major|sgt|lt|hon|prof|professor)\.?$/i;

/** A person's name the way it is said: "Parke, James Morton" is "James Morton Parke". */
export function saidName(name: string): string {
  const [last = "", first = "", ...rest] = name.split(",").map((part) => part.trim());
  if (last === "" || first === "" || rest.length > 1) return name;
  const [title = ""] = rest;
  if (AFTER.test(first) && title === "") return `${last} ${first}`;
  if (title === "") return `${first} ${last}`;
  if (AFTER.test(title)) return `${first} ${last} ${title}`;
  if (BEFORE.test(title)) return `${title} ${first} ${last}`;
  return name;
}
