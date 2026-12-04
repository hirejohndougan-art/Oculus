/**
 * Dates and types as visitors read them on the public pages (S-187).
 * Public output keeps EDTF dates and DCMI type URIs as they are (D-012):
 * harvesters and JSON-LD need them exact. Pages show them in words:
 * "July 14, 1949", "about 1909", "1880 to 1889", "1880s", "Physical object".
 * Anything these don't recognize is shown as it is.
 */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** A DCMI type's name in words ("Physical object"), or the value itself. */
export function typeWords(value: string): string {
  if (!value.startsWith(DCMI_TYPE)) return value;
  const name = value.slice(DCMI_TYPE.length);
  if (!/^[A-Z][A-Za-z]*$/.test(name)) return value;
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One EDTF date (no interval or set), in words, or undefined. */
function oneDate(text: string): string | undefined {
  const m = /^(-?\d{4}|\d{2}X{2}|\d{3}X)(?:-(\d{2})(?:-(\d{2}))?)?([?~%]?)$/.exec(text);
  if (m === null) return undefined;
  const [, yearText = "", monthText, dayText, mark = ""] = m;
  let words: string;
  if (/^\d{3}X$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = `${yearText.slice(0, 3)}0s`;
  } else if (/^\d{2}XX$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = `${yearText.slice(0, 2)}00s`;
  } else {
    const year = yearText.startsWith("-")
      ? `${String(Number(yearText.slice(1)))} BCE`
      : String(Number(yearText));
    if (monthText === undefined) words = year;
    else {
      const month = Number(monthText);
      // EDTF's seasons (21–24) and the like: shown as they are.
      if (month < 1 || month > 12) return undefined;
      const name = MONTHS[month - 1] ?? "";
      words =
        dayText === undefined ? `${name} ${year}` : `${name} ${String(Number(dayText))}, ${year}`;
    }
  }
  if (mark === "~") return `about ${words}`;
  if (mark === "?") return `${words} (uncertain)`;
  if (mark === "%") return `about ${words} (uncertain)`;
  return words;
}

/** An EDTF date, interval or set in words, or the value itself. */
export function dateWords(value: string): string {
  const text = value.trim();
  const single = oneDate(text);
  if (single !== undefined) return single;
  // An interval: "1880/1889", "../1919", "1909/..".
  const slash = text.split("/");
  if (slash.length === 2) {
    const [from = "", to = ""] = slash;
    const a = from === ".." || from === "" ? undefined : oneDate(from);
    const b = to === ".." || to === "" ? undefined : oneDate(to);
    if (a !== undefined && b !== undefined) return `${a} to ${b}`;
    if (a === undefined && (from === ".." || from === "") && b !== undefined) {
      return `${b} or earlier`;
    }
    if (b === undefined && (to === ".." || to === "") && a !== undefined) return `${a} or later`;
    return value;
  }
  // A set: "{1898,1938..1988,1998}" (all of these) or "[1667,1668]" (one of these).
  const set = /^([{[])(.*)([}\]])$/.exec(text);
  if (set !== null) {
    const [, open = "", inside = "", close = ""] = set;
    if ((open === "{") !== (close === "}")) return value;
    const parts: string[] = [];
    for (const part of inside.split(",")) {
      const range = part.split("..");
      if (range.length === 1) {
        const one = oneDate(part.trim());
        if (one === undefined) return value;
        parts.push(one);
      } else if (range.length === 2) {
        const [x = "", y = ""] = range;
        const a = x.trim() === "" ? undefined : oneDate(x.trim());
        const b = y.trim() === "" ? undefined : oneDate(y.trim());
        if (a !== undefined && b !== undefined) parts.push(`${a} to ${b}`);
        else if (a === undefined && x.trim() === "" && b !== undefined)
          parts.push(`${b} or earlier`);
        else if (b === undefined && y.trim() === "" && a !== undefined) parts.push(`${a} or later`);
        else return value;
      } else return value;
    }
    if (parts.length === 0) return value;
    const joiner = open === "{" ? "and" : "or";
    return parts.length === 1
      ? (parts[0] ?? value)
      : `${parts.slice(0, -1).join(", ")} ${joiner} ${parts.at(-1) ?? ""}`;
  }
  return value;
}
