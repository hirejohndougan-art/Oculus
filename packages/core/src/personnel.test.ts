// The people a site names in public (T-201, D-730): a site's groups, one
// profile checked whole, its address from its name, and what the public
// reader's answer becomes. Everyone here is invented.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERSONNEL_TYPES,
  PROFILE_FIELDS,
  checkPersonnelProfile,
  checkPersonnelTypes,
  peopleByType,
  personnelTypesOf,
  profileSlug,
  publicPeopleOf,
} from "./personnel.js";
import type { Validated } from "./issues.js";

const PHOTO = "11111111-1111-4111-8111-111111111111";
const ok = <T>(r: Validated<T>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
};
const codes = (r: Validated<unknown>) => (r.ok ? [] : r.issues.map((i) => i.code));

const full = {
  name: "Ada Invented",
  title: "Archivist",
  biography: ["Cares for the maps."],
  expertise: ["Maps", "Photographs"],
  since: 2015,
  until: null,
  email: "Ada@Example.org",
  phone: "555-0100",
  website: "example.org/ada",
  photoMediaId: PHOTO,
  show: [...PROFILE_FIELDS],
};

describe("a profile", () => {
  it("needs only a name, and shows nothing until something is turned on", () => {
    expect(ok(checkPersonnelProfile({ name: " Ada Invented " }))).toEqual({
      name: "Ada Invented",
      title: "",
      biography: [],
      expertise: [],
      since: null,
      until: null,
      email: "",
      phone: "",
      website: "",
      photoMediaId: null,
      show: [],
    });
  });

  it("keeps every field in its stored form", () => {
    expect(ok(checkPersonnelProfile(full))).toEqual({
      ...full,
      email: "ada@example.org",
      website: "https://example.org/ada",
    });
    // Read back, it is the same.
    const stored = ok(checkPersonnelProfile(full));
    expect(ok(checkPersonnelProfile(JSON.parse(JSON.stringify(stored))))).toEqual(stored);
  });

  it("refuses what it can't keep, and a field turned on with nothing in it", () => {
    expect(codes(checkPersonnelProfile({}))).toEqual(["not_text"]);
    expect(codes(checkPersonnelProfile(null))).toEqual(["not_an_object"]);
    expect(codes(checkPersonnelProfile({ ...full, email: "ada" }))).toContain("invalid_email");
    expect(codes(checkPersonnelProfile({ ...full, website: "javascript:alert(1)" }))).toContain(
      "invalid_website",
    );
    expect(codes(checkPersonnelProfile({ ...full, website: "https://a:b@example.org" }))).toContain(
      "invalid_website",
    );
    expect(codes(checkPersonnelProfile({ ...full, until: 2001 }))).toEqual(["ends_before_start"]);
    expect(codes(checkPersonnelProfile({ ...full, since: "2015" }))).toContain("invalid_year");
    expect(codes(checkPersonnelProfile({ ...full, password: "x" }))).toEqual(["unknown_key"]);
    expect(codes(checkPersonnelProfile({ ...full, show: ["name"] }))).toEqual(["invalid_field"]);
    for (const field of PROFILE_FIELDS) {
      expect([field, codes(checkPersonnelProfile({ name: "Ada", show: [field] }))]).toEqual([
        field,
        ["nothing_to_show"],
      ]);
    }
  });

  it("has an address from its name, its own on the site", () => {
    expect(profileSlug("Zoë O’Invented-Núñez", new Set())).toBe("zoe-o-invented-nunez");
    expect(profileSlug("Ada", new Set(["ada", "ada-2"]))).toBe("ada-3");
    expect(profileSlug("王", new Set())).toBe("person");
    const long = "a".repeat(200);
    const first = profileSlug(long, new Set());
    expect(first).toHaveLength(80);
    expect(profileSlug(long, new Set([first]))).toHaveLength(80);
  });
});

describe("a site's groups", () => {
  it("start as four, and take new ones, new names and a new order", () => {
    expect(personnelTypesOf(null)).toBe(DEFAULT_PERSONNEL_TYPES);
    const next = ok(
      checkPersonnelTypes([
        { name: "Oral historian", plural: "Oral historians" },
        { key: "archivist", name: "Keeper", plural: "Keepers" },
      ]),
    );
    expect(next).toEqual([
      { key: "oral-historian", name: "Oral historian", plural: "Oral historians" },
      { key: "archivist", name: "Keeper", plural: "Keepers" },
    ]);
    expect(personnelTypesOf(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  it("never share a key or a name", () => {
    // A new group named as an old one's key gets a key of its own.
    expect(
      ok(
        checkPersonnelTypes([
          { name: "Archivist", plural: "Archivists" },
          { key: "archivist", name: "Keeper", plural: "Keepers" },
        ]),
      ).map((t) => t.key),
    ).toEqual(["archivist-2", "archivist"]);
    expect(
      codes(
        checkPersonnelTypes([
          { name: "Staff", plural: "Staff" },
          { name: "staff", plural: "Others" },
        ]),
      ),
    ).toEqual(["duplicate_name"]);
    expect(codes(checkPersonnelTypes([]))).toEqual(["invalid_types"]);
  });
});

describe("what the public reader answered", () => {
  it("is checked again, a person who doesn't pass left out", () => {
    const { types, people } = publicPeopleOf({
      types: null,
      people: [
        { slug: "ada", type: "archivist", name: "Ada", title: "Archivist" },
        { slug: "../x", type: "archivist", name: "Bad address" },
        { slug: "eve", type: "archivist", name: "Eve", website: "javascript:alert(1)" },
        { slug: "sam", type: "archivist", name: "Sam", userId: PHOTO },
        "junk",
      ],
    });
    expect(types).toBe(DEFAULT_PERSONNEL_TYPES);
    expect(people).toEqual([{ slug: "ada", type: "archivist", name: "Ada", title: "Archivist" }]);
    expect(publicPeopleOf(null).people).toEqual([]);
  });

  it("is grouped in the site's order, one group by its key or its name", () => {
    const people = [
      { slug: "vic", type: "volunteer", name: "Vic" },
      { slug: "ada", type: "archivist", name: "Ada" },
      { slug: "lost", type: "gone", name: "Lost" },
    ];
    const groups = (only?: string) =>
      peopleByType(DEFAULT_PERSONNEL_TYPES, people, only).map((g) => [
        g.type.key,
        g.people.map((p) => p.slug),
      ]);
    expect(groups()).toEqual([
      ["archivist", ["ada"]],
      ["volunteer", ["vic"]],
    ]);
    expect(groups("volunteer")).toEqual([["volunteer", ["vic"]]]);
    expect(groups(" Volunteers ")).toEqual([["volunteer", ["vic"]]]);
    expect(groups("board")).toEqual([]);
  });
});
