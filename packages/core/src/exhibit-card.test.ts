import { describe, expect, it } from "vitest";
import { cardPictures, checkExhibitCard, type ExhibitCard } from "./exhibit-card.js";
import type { Issue } from "./issues.js";
import { validateExhibitWords } from "./site-pages.js";

const ID = "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071";
const OTHER = "2c8f3c4d-5e6f-4a71-9b2c-3d4e5f607182";

function check(card: unknown): {
  readonly card: ExhibitCard | undefined;
  readonly codes: string[];
} {
  const issues: Issue[] = [];
  const read = checkExhibitCard(card, ["card"], issues);
  return { card: read, codes: issues.map((i) => i.code) };
}

describe("an exhibit's card (S-1320)", () => {
  it("keeps what was chosen, and nothing for one that changes nothing", () => {
    const card = {
      photos: [{ recordId: ID, description: "The depot", focus: "top" }, { mediaId: OTHER }],
      name: "The depot",
      text: "Trains.",
      button: "Begin",
      style: "label",
      tone: "light",
      colors: "site",
    };
    expect(check(card)).toEqual({ card, codes: [] });
    expect(cardPictures(check(card).card)).toEqual({ mediaIds: [OTHER], recordIds: [ID] });
    expect(check({})).toEqual({ card: undefined, codes: [] });
    expect(check({ photos: [] })).toEqual({ card: undefined, codes: [] });
    expect(check(undefined)).toEqual({ card: undefined, codes: [] });
    expect(cardPictures(undefined)).toEqual({ mediaIds: [], recordIds: [] });
  });

  it.each([
    [{ photos: [{}] }, "invalid_photo"],
    [{ photos: [{ recordId: ID, mediaId: OTHER }] }, "invalid_photo"],
    [{ photos: [{ recordId: "x" }] }, "invalid_photo"],
    [{ photos: ["x"] }, "not_an_object"],
    [{ photos: {} }, "not_a_list"],
    [{ photos: Array.from({ length: 7 }, () => ({ recordId: ID })) }, "too_many"],
    [{ photos: [{ recordId: ID, focus: "left" }] }, "invalid_choice"],
    [{ photos: [{ recordId: ID, src: "https://example.org/a.jpg" }] }, "unknown_key"],
    [{ style: "over" }, "invalid_choice"],
    [{ tone: "grey" }, "invalid_choice"],
    [{ colors: "exhibit" }, "invalid_choice"],
    [{ html: "<b>" }, "unknown_key"],
    ["card", "not_an_object"],
  ])("refuses %j", (card, code) => {
    expect(check(card)).toEqual({ card: undefined, codes: [code] });
  });

  it("is one of an exhibit's own words", () => {
    const words = { id: ID, title: "Trains", card: { name: "All aboard" } };
    expect(validateExhibitWords(words)).toEqual({ ok: true, value: words });
    expect(validateExhibitWords({ ...words, card: { style: "over" } }).ok).toBe(false);
  });
});
