// Reading a Nomenclature 4.0 file (S-558a, D-588): the hierarchy's levels
// and parents are checked; a file with problems is refused whole. The terms
// below are Nomenclature-like, invented for the test.
import { describe, expect, it } from "vitest";
import { readNomenclatureFile } from "./nomenclature.js";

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
