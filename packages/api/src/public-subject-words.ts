/**
 * What a subject heading says after its first part, in plain words (S-2920):
 * "Railroad stations--Texas--Dickinson--1960-1970" is, under "Railroad
 * stations", "Dickinson, 1960 to 1970". Reading only: the headings
 * themselves, their addresses and what a search finds are never changed.
 */
import { pt } from "./public-words.js";

/** The states and countries a heading names before a place in them. */
const LARGER: ReadonlySet<string> = new Set(
  `Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii
Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan
Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico
New York (State)|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island
South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington (State)|West Virginia
Wisconsin|Wyoming|Puerto Rico|Alberta|British Columbia|Manitoba|New Brunswick|Nova Scotia|Ontario
Québec (Province)|Saskatchewan|United States|Canada|Mexico|England|Scotland|Wales|Ireland|France
Germany|Italy|Spain|Portugal|Belgium|Netherlands|Poland|Austria|Greece|Norway|Sweden|Denmark
Japan|China|India|Philippines|Australia|New Zealand|Cuba|Brazil`
    .split(/[|\n]/)
    .map((name) => name.trim()),
);

/** What a heading says about a subject wherever it is, so never a place in one. */
const ASPECTS =
  /^(?:history|maps|pictorial works|social (?:life and customs|conditions|aspects)|economic (?:conditions|aspects)|politics and government|buildings, structures, etc\.?|biography|genealogy|directories|periodicals|newspapers|description and travel|census|photographs|design and construction|(?:conservation|remodeling|restoration|protection).*|equipment and supplies|officials and employees|anniversaries, etc\.?|exhibitions|law and legislation|safety measures|statistics|sources|study and teaching|religion|race relations|intellectual life|antiquities|geography|climate|surveys|registers|dwellings|homes and haunts|death and burial|interviews|correspondence|diaries|poetry|fiction|drama|collectibles|marketing|finance|management|employees|membership|music|songs and music|uniforms|costume|catalogs|bibliography|guidebooks|aerial (?:views|photographs)|tours|early works.*|juvenile literature|miscellanea|humor|personal narratives.*|causes|campaigns.*|participation.*|women|children|to \d{4}|\d{1,2}(?:st|nd|rd|th) century)$/i;

const SPAN = /^(\d{4})\s*[-–]\s*(\d{4})?$/;

export interface SubjectParts {
  /** The place, without the state or country it is in ("Dickinson"). */
  readonly where?: string;
  /** Its years as the heading writes them ("1960-1970"). */
  readonly when?: string;
  /** Everything after the first part, in words; none when there is nothing after it. */
  readonly rest: readonly string[];
}

/** What a heading says after its first part. */
export function subjectParts(heading: string): SubjectParts {
  const parts = heading
    .split("--")
    .slice(1)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const rest: string[] = [];
  let where: string | undefined;
  let when: string | undefined;
  parts.forEach((part, n) => {
    const next = parts[n + 1];
    if (LARGER.has(part)) {
      // "Texas--Dickinson" is Dickinson; "Texas--History" is Texas.
      if (next !== undefined && !/^\d/.test(next) && !ASPECTS.test(next)) {
        where = next;
        return;
      }
      where ??= part;
    } else if (SPAN.test(part)) when ??= part;
    rest.push(part);
  });
  return {
    ...(where === undefined ? {} : { where }),
    ...(when === undefined ? {} : { when }),
    rest,
  };
}

/** "1960 to 1970", or "1960 on"; the words as they are when they are no span of years. */
export function spanWords(span: string, language?: string): string {
  const m = SPAN.exec(span);
  if (m === null) return span;
  return m[2] === undefined
    ? pt(language, "public.subjects.since", { from: m[1] ?? "" })
    : pt(language, "public.names.years", { from: m[1] ?? "", to: m[2] });
}

/** What a heading adds to its first part, in plain words; "In general" when nothing. */
export function restWords(heading: string, language?: string): string {
  const { rest } = subjectParts(heading);
  return rest.length === 0
    ? pt(language, "public.subjects.in_general")
    : rest.map((part) => spanWords(part, language)).join(", ");
}
