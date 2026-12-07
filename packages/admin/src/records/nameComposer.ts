/**
 * The authorized form of an agent's name from its parts (T-138b2, D-295):
 * the browser's copy of core's `composeAuthorizedName`, so the editor can
 * show the name as it is typed without a request. The order is LCNAF's:
 * persons `Surname, Forenames (Fuller form), Title, Dates`; families
 * `Surname (Family : Dates : Place : Prominent member)`; organizations
 * `Name. Subordinate. Subordinate (Place : Dates)`. nameComposer.test.ts
 * checks it gives what core gives. The server checks the title it becomes
 * like any other.
 */

export interface NameParts {
  readonly name: string;
  readonly forenames: string;
  readonly fullerForm: string;
  readonly title: string;
  readonly dates: string;
  readonly place: string;
  readonly prominentMember: string;
  /** Organizations: one subordinate unit per line. */
  readonly subordinate: string;
}

export const EMPTY_NAME_PARTS: NameParts = {
  name: "",
  forenames: "",
  fullerForm: "",
  title: "",
  dates: "",
  place: "",
  prominentMember: "",
  subordinate: "",
};

const tidy = (text: string): string => text.replace(/\s+/g, " ").trim();

/** An EDTF year interval written as LCNAF writes dates. */
function shownDates(text: string): string {
  const m = /^(-?\d{1,4}|\.\.)?\/(-?\d{1,4}|\.\.)?$/.exec(text);
  if (m === null) return text;
  const from = m[1] === undefined || m[1] === ".." ? "" : m[1];
  const to = m[2] === undefined || m[2] === ".." ? "" : m[2];
  return from === "" && to === "" ? text : `${from}-${to}`;
}

/** The composed name, or "" while the name part is empty. */
export function composeName(agentType: string, parts: NameParts): string {
  const name = tidy(parts.name);
  if (name === "") return "";
  const dates = tidy(parts.dates) === "" ? undefined : shownDates(tidy(parts.dates));
  const opt = (text: string): string | undefined => (tidy(text) === "" ? undefined : tidy(text));
  if (agentType === "family") {
    const qualifiers = ["Family", dates, opt(parts.place), opt(parts.prominentMember)].filter(
      (x) => x !== undefined,
    );
    return `${name} (${qualifiers.join(" : ")})`;
  }
  if (agentType === "organization") {
    const units = parts.subordinate
      .split("\n")
      .map(tidy)
      .filter((u) => u !== "");
    const joined = [name, ...units]
      .map((u, i, all) => (i < all.length - 1 && !/[.!?]$/.test(u) ? `${u}.` : u))
      .join(" ");
    const qualifiers = [opt(parts.place), dates].filter((x) => x !== undefined);
    return qualifiers.length === 0 ? joined : `${joined} (${qualifiers.join(" : ")})`;
  }
  const forenames = opt(parts.forenames);
  const fuller = opt(parts.fullerForm);
  return [
    [name, forenames].filter((x) => x !== undefined).join(", ") +
      (fuller === undefined ? "" : ` (${fuller})`),
    opt(parts.title),
    dates,
  ]
    .filter((x) => x !== undefined && x !== "")
    .join(", ");
}
