// Reading a Nomenclature 4.0 file (S-558a, D-588): the hierarchy's levels
// and parents are checked; a file with problems is refused whole. The terms
// below are Nomenclature-like, invented for the test.
import { describe, expect, it } from "vitest";
import {
  nomenclatureStems,
  readNomenclatureFile,
  scoreNomenclatureCandidate,
  type NomenclatureCandidate,
} from "./nomenclature.js";

const FILE = [
  "id,label,parent,level",
  "1,Built Environment Objects,,category",
  "2,Furnishings,1,class",
  "3,Household Accessory,2,sub-class",
  '4,"Jar, Water",3,primary',
  "5,Jar,3,primary",
  "6,Jar; Canning,5,secondary",
].join("\n");

describe("readNomenclatureFile (S-558a)", () => {
  it("reads the terms with their parents and levels", () => {
    const read = readNomenclatureFile(FILE);
    expect(read.ok && read.value.map((t) => [t.id, t.label, t.parent, t.level])).toEqual([
      [1, "Built Environment Objects", null, "category"],
      [2, "Furnishings", 1, "class"],
      [3, "Household Accessory", 2, "sub-class"],
      [4, "Jar, Water", 3, "primary"],
      [5, "Jar", 3, "primary"],
      [6, "Jar; Canning", 5, "secondary"],
    ]);
  });

  it("refuses a file whose hierarchy doesn't hold, naming each row", () => {
    const bad = [
      "id,label,parent,level",
      "1,Category,,category",
      "2,Orphan,99,primary",
      "3,Class under nothing,,class",
      "4,Primary under a category,1,primary",
      "1,Again,,category",
      "x,Not a number,,category",
      "5,Odd level,1,kind",
    ].join("\n");
    const read = readNomenclatureFile(bad);
    expect(read.ok ? [] : read.issues.map((i) => [i.path[0], i.code])).toEqual([
      [6, "repeated_id"],
      [7, "invalid_id"],
      [8, "invalid_level"],
      [3, "unknown_parent"],
      [4, "parent_required"],
      [5, "wrong_parent_level"],
    ]);
    expect(readNomenclatureFile("id,label\n1,A").ok).toBe(false);
    expect(readNomenclatureFile(42).ok).toBe(false);
  });
});

describe("matching an older name to 4.0 terms (S-558c)", () => {
  const term = (
    label: string,
    extra: Partial<NomenclatureCandidate> = {},
  ): NomenclatureCandidate => ({
    label,
    level: "primary",
    category: "Invented Furnishings",
    className: "Invented Household Accessory",
    subClass: null,
    ...extra,
  });

  it("reads words without case, stop words or plural endings", () => {
    expect(nomenclatureStems("Jars, Water")).toEqual(["jar", "water"]);
    expect(nomenclatureStems("Box of Matches")).toEqual(["box", "match"]);
    expect(nomenclatureStems("Glass")).toEqual(["glass"]);
    expect(nomenclatureStems(" , ")).toEqual([]);
  });

  it("puts the same name first, then all the words, then some", () => {
    const same = scoreNomenclatureCandidate("Jar, Water", term("Jar, Water"));
    const all = scoreNomenclatureCandidate("Jar, Water", term("Jar, Water, Storage"));
    const some = scoreNomenclatureCandidate("Jar, Water", term("Jar, Storage"));
    expect([same?.fit, all?.fit, some?.fit]).toEqual(["same_name", "all_words", "some_words"]);
    expect(same?.score ?? 0).toBeGreaterThan(all?.score ?? 0);
    expect(all?.score ?? 0).toBeGreaterThan(some?.score ?? 0);
    // Word order and case don't matter.
    expect(scoreNomenclatureCandidate("water jar", term("Jar, Water"))?.fit).toBe("same_name");
    expect(scoreNomenclatureCandidate("Jar, Water", term("Bowl, Sugar"))).toBeUndefined();
  });

  it("prefers the head noun, the older category's words, and object terms", () => {
    const head = scoreNomenclatureCandidate("Jar, Water", term("Jar, Oil"))?.score ?? 0;
    const notHead = scoreNomenclatureCandidate("Jar, Water", term("Pitcher, Water"))?.score ?? 0;
    expect(head).toBeGreaterThan(notHead);
    const hinted =
      scoreNomenclatureCandidate(
        "Jar, Water",
        term("Jar, Water, Storage"),
        "Building Furnishings / Household Accessory",
      )?.score ?? 0;
    const plain = scoreNomenclatureCandidate("Jar, Water", term("Jar, Water, Storage"))?.score ?? 0;
    expect(hinted).toBeGreaterThan(plain);
    const asClass = scoreNomenclatureCandidate("Jar", term("Jar", { level: "class" }))?.score ?? 0;
    const asObject = scoreNomenclatureCandidate("Jar", term("Jar"))?.score ?? 0;
    expect(asObject).toBeGreaterThan(asClass);
  });
});
