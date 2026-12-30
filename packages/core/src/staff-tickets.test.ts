// Finding a ticket like the one being typed (S-3310).
import { describe, expect, it } from "vitest";
import { similarTitles, wordStarts } from "./staff-tickets.js";

const at = (...titles: string[]) => titles.map((title) => ({ title }));

describe("similar tickets", () => {
  it("share at least half of the longer words, whatever their endings and accents", () => {
    const all = at(
      "Labels print off the edge of the sheet",
      "Scans stop uploading",
      "Étiquette mal imprimée",
    );
    expect(similarTitles("Label is cut", all, 3)).toEqual(
      at("Labels print off the edge of the sheet"),
    );
    expect(similarTitles("etiquettes", all, 3)).toEqual(at("Étiquette mal imprimée"));
    expect(similarTitles("uploading labels fails today", all, 3)).toEqual([]);
    expect(similarTitles("it is a", all, 3)).toEqual([]);
  });

  it("come best first, and only so many", () => {
    const all = at("Print", "Print labels", "Print labels sideways");
    expect(similarTitles("print labels sideways", all, 2)).toEqual(
      at("Print labels sideways", "Print labels"),
    );
    expect([...wordStarts("Labels, labels!")]).toEqual(["label"]);
  });
});
