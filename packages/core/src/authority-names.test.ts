// The name composer (T-138b1, D-295): the authorized form of a name from its
// parts, in the order LCNAF headings use. Names are invented or from DACS's
// own examples.
import { describe, expect, it } from "vitest";
import { MAX_NAME_PART_LENGTH, MAX_TITLE_LENGTH, composeAuthorizedName } from "./index.js";

function name(input: unknown): string {
  const r = composeAuthorizedName(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}
function codes(input: unknown): string[] {
  const r = composeAuthorizedName(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
}

describe("composeAuthorizedName", () => {
  it("persons: surname, forenames (fuller form), title, dates", () => {
    expect(
      name({
        type: "person",
        name: "Cadell",
        forenames: "T.",
        fullerForm: "Thomas",
        dates: "1742-1802",
      }),
    ).toBe("Cadell, T. (Thomas), 1742-1802");
    expect(
      name({ type: "person", name: "Haworth", forenames: "Kent MacLean", dates: "1946/.." }),
    ).toBe("Haworth, Kent MacLean, 1946-");
    expect(name({ type: "person", name: "Plato" })).toBe("Plato");
    expect(
      name({
        type: "person",
        name: "Example",
        forenames: "Jane",
        title: "Jr.",
        dates: "1880/1950",
      }),
    ).toBe("Example, Jane, Jr., 1880-1950");
    expect(name({ type: "person", name: "  Example ", forenames: "  Jane   Q. " })).toBe(
      "Example, Jane Q.",
    );
  });

  it("families: surname (Family : dates : place : member)", () => {
    expect(name({ type: "family", name: "Smith" })).toBe("Smith (Family)");
    expect(
      name({ type: "family", name: "Smith", dates: "1850/1950", place: "Dickinson, Tex." }),
    ).toBe("Smith (Family : 1850-1950 : Dickinson, Tex.)");
    expect(
      name({ type: "family", name: "Example", prominentMember: "Example, Jane, 1880-1950" }),
    ).toBe("Example (Family : Example, Jane, 1880-1950)");
  });

  it("organizations: name. subordinate units (place : dates)", () => {
    expect(
      name({ type: "organization", name: "Invented Historical Society", place: "Dickinson, Tex." }),
    ).toBe("Invented Historical Society (Dickinson, Tex.)");
    expect(
      name({
        type: "organization",
        name: "Invented County",
        subordinate: ["Office of the Clerk", "Records Division"],
      }),
    ).toBe("Invented County. Office of the Clerk. Records Division");
    expect(
      name({
        type: "organization",
        name: "Example Co.",
        subordinate: ["Archives"],
        dates: "1901/1950",
      }),
    ).toBe("Example Co. Archives (1901-1950)");
  });

  it("leaves dates that aren't a year interval as written", () => {
    expect(name({ type: "person", name: "Example", dates: "active 1890" })).toBe(
      "Example, active 1890",
    );
    expect(name({ type: "person", name: "Example", dates: "18XX" })).toBe("Example, 18XX");
  });

  it("refuses what isn't name parts, naming the part, never quoting it", () => {
    expect(codes(null)).toEqual(["not_an_object"]);
    expect(codes([])).toEqual(["not_an_object"]);
    expect(codes({ type: "place", name: "x" })).toEqual(["invalid_type"]);
    expect(codes({ type: "person" })).toEqual(["name_required"]);
    expect(codes({ type: "person", name: "   " })).toEqual(["name_required"]);
    expect(codes({ type: "person", name: 5 })).toEqual(["not_text"]);
    expect(codes({ type: "person", name: "x", place: "y" })).toEqual(["unknown_part"]);
    expect(codes({ type: "person", name: "x\u202ey" })).toEqual(["bad_text"]);
    expect(codes({ type: "person", name: "x\u0000" })).toEqual(["bad_text"]);
    expect(codes({ type: "person", name: "x".repeat(MAX_NAME_PART_LENGTH + 1) })).toEqual([
      "too_long",
    ]);
    expect(codes({ type: "organization", name: "x", subordinate: "y" })).toEqual(["not_a_list"]);
    expect(codes({ type: "organization", name: "x", subordinate: Array(21).fill("y") })).toEqual([
      "not_a_list",
    ]);
    expect(codes({ type: "organization", name: "x", subordinate: [1] })).toEqual(["not_text"]);
    const r = composeAuthorizedName({ type: "person", name: "secret\u202e" });
    expect(JSON.stringify(r)).not.toContain("secret");
  });

  it("refuses a whole name longer than a title may be", () => {
    const long = "x".repeat(MAX_NAME_PART_LENGTH);
    expect(codes({ type: "organization", name: long, subordinate: [long, long, long] })).toEqual(
      MAX_TITLE_LENGTH < 4 * MAX_NAME_PART_LENGTH ? ["too_long"] : [],
    );
  });

  it("runs no getters and never throws", () => {
    let ran = false;
    const sneaky = {
      type: "person",
      get name() {
        ran = true;
        return "x";
      },
    };
    expect(codes(sneaky)).toEqual(["not_text"]);
    expect(ran).toBe(false);
    const proxy = new Proxy(
      { type: "person", name: "x" },
      {
        getOwnPropertyDescriptor() {
          throw new Error("trap");
        },
      },
    );
    expect(composeAuthorizedName(proxy).ok).toBe(false);
    let indexRan = false;
    const units: string[] = ["a"];
    Object.defineProperty(units, 1, {
      enumerable: true,
      get() {
        indexRan = true;
        return "b";
      },
    });
    expect(codes({ type: "organization", name: "x", subordinate: units })).toEqual(["not_text"]);
    expect(indexRan).toBe(false);
    expect(codes({ type: "organization", name: "x", subordinate: new Proxy(["a"], {}) })).toEqual([
      "not_a_list",
    ]);
  });
});
