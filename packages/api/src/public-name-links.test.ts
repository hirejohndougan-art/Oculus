// Names in an exhibit's text that lead to their records (S-2450). Every name
// is invented.
import type { BlueprintPage } from "@oculus/core/blueprint";
import { describe, expect, it } from "vitest";
import { linkNames, nameIndex, namedOn, namesOf, type NamedRecord } from "./public-name-links.js";

const person = (id: string, title: string): NamedRecord => ({
  ...{ id, title, kind: "agent", agentType: "person" },
});
const place = (id: string, title: string): NamedRecord => ({
  ...{ id, title, kind: "place", agentType: null },
});
const page = (...paragraphs: readonly unknown[]): BlueprintPage =>
  ({
    v: 1,
    elements: [
      {
        ...{ id: "s", elType: "section", settings: {} },
        elements: [
          {
            ...{ id: "c", elType: "column", settings: {} },
            elements: [
              {
                ...{ id: "h", elType: "widget", widgetType: "heading" },
                settings: { title: "James Marsh and the bayou" },
              },
              {
                ...{ id: "t", elType: "widget", widgetType: "text-editor" },
                settings: {
                  editor: paragraphs.map((p) => ({
                    type: "paragraph",
                    runs: typeof p === "string" ? [{ text: p }] : p,
                  })),
                },
              },
            ],
          },
        ],
      },
    ],
  }) as unknown as BlueprintPage;
/** The text as drawn, each link as [name](id). */
const said = (p: BlueprintPage) =>
  JSON.stringify(p, (_key, value: unknown) => value)
    .match(/"runs":\[.*?\](?=\})/g)
    ?.map((runs) =>
      (JSON.parse(runs.slice(7)) as { text: string; link?: { recordId: string } }[])
        .map((r) => (r.link === undefined ? r.text : `[${r.text}](${r.link.recordId})`))
        .join(""),
    );

describe("the ways a record's name is written", () => {
  it("are given name first, without dates or what is in brackets", () => {
    expect(namesOf(person("1", "Marsh, James Morton, 1866-1934"))).toEqual([
      "James Morton Marsh",
      "James Marsh",
    ]);
    expect(namesOf(person("1", "Marsh, J. M., 1866-"))).toEqual(["J. M. Marsh"]);
    expect(namesOf(place("2", "Invented High School (Dickinson, Tex.)"))).toEqual([
      "Invented High School",
    ]);
  });

  it("are never one word, a place and its state, or in small letters", () => {
    expect(namesOf(place("2", "Dickinson (Tex.)"))).toEqual([]);
    expect(namesOf(place("2", "Hearne, Texas"))).toEqual([]);
    expect(namesOf(place("2", "the old bridge"))).toEqual([]);
    expect(
      namesOf({ id: "3", kind: "agent", agentType: "corporate_body", title: "Marsh, Ada, & Co." }),
    ).toEqual([]);
  });
});

describe("names in an exhibit's text (S-2450)", () => {
  const index = nameIndex([
    person("james", "Marsh, James Morton, 1866-1934"),
    person("ada-1", "Ng, Ada, 1900-1950"),
    person("ada-2", "Ng, Ada, 1931-"),
    place("school", "Invented High School (Dickinson, Tex.)"),
    place("gym", "Invented High School Gymnasium"),
  ]);
  const all = new Set(["james", "ada-1", "ada-2", "school", "gym"]);

  it("link the first mention of each, whole names only, the longest first", () => {
    const now = linkNames(
      page(
        "James Marsh's depot stood by Invented High School Gymnasium. James Morton Marsh ran it.",
        "Invented High School came later, and St. James Marshall did not.",
      ),
      index,
      all,
    );
    expect(said(now)).toEqual([
      "[James Marsh](james)'s depot stood by [Invented High School Gymnasium](gym). James Morton Marsh ran it.",
      "[Invented High School](school) came later, and St. James Marshall did not.",
    ]);
    // A heading keeps its plain words.
    expect(JSON.stringify(now)).toContain('"title":"James Marsh and the bayou"');
  });

  it("leave a name two records share, one that may not be shown, and one linked by hand", () => {
    const words = page("Ada Ng met James Marsh at Invented High School.", [
      { text: "More: " },
      { text: "the agent", link: { type: "record", recordId: "james" } },
    ]);
    expect(namedOn(words, index)).toEqual(["school"]);
    expect(said(linkNames(words, index, new Set(["james"])))).toEqual([
      "Ada Ng met James Marsh at Invented High School.",
      "More: [the agent](james)",
    ]);
  });
});
