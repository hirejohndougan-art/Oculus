// The files a spreadsheet names matched to the chosen ones (T-116).
import { describe, expect, it } from "vitest";
import { matchSheetFiles } from "./sheetFiles";

const file = (name: string) => new File(["x"], name);

describe("matchSheetFiles", () => {
  it("matches by name whatever its capitals, and by a name without its ending", () => {
    const [cup, jug] = [file("Cup.JPG"), file("jug.v2.tif")];
    const got = matchSheetFiles(
      [{ row: 2, recordId: "a", files: ["cup.jpg"] }, { row: 3, files: ["jug.v2"] }, { row: 4 }],
      [cup, jug],
    );
    expect(got.sends).toEqual([
      { row: 2, recordId: "a", name: "cup.jpg", file: cup },
      { row: 3, name: "jug.v2", file: jug },
    ]);
    expect([got.missing, got.twice, got.unused]).toEqual([[], [], []]);
  });

  it("lists names not found, names two files have, and files not named", () => {
    const got = matchSheetFiles(
      [{ row: 2, files: ["a.jpg", "b.jpg", "c"] }],
      [file("a.jpg"), file("A.jpg"), file("c.jpg"), file("c.tif"), file("z.jpg")],
    );
    expect(got.sends).toEqual([]);
    expect(got.missing).toEqual([{ row: 2, name: "b.jpg" }]);
    expect(got.twice).toEqual([
      { row: 2, name: "a.jpg" },
      { row: 2, name: "c" },
    ]);
    expect(got.unused.map((f) => f.name)).toEqual(["z.jpg"]);
  });

  it("sends one file to each row that names it", () => {
    const both = file("both.jpg");
    const got = matchSheetFiles(
      [
        { row: 2, files: ["both.jpg"] },
        { row: 3, files: ["both.jpg"] },
      ],
      [both],
    );
    expect(got.sends.map((s) => s.row)).toEqual([2, 3]);
  });
});
