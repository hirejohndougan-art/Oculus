// A picture's citation (S-2760): what it may hold, and what it says under
// the picture and in the page's sources. Every name is invented.
import { describe, expect, it } from "vitest";
import { checkPictureCitation, citedSource } from "./picture-citation.js";

const source = (from: string) => `Source: ${from}`;

describe("a picture's citation (S-2760)", () => {
  it("keeps what was typed, trimmed, and leaves out what is empty", () => {
    expect(
      checkPictureCitation({
        title: "  Crates ",
        creator: "",
        url: "https://photos.example.org/item/123",
        permission: "credit",
      }),
    ).toEqual({
      ok: true,
      value: {
        title: "Crates",
        url: "https://photos.example.org/item/123",
        permission: "credit",
      },
    });
  });

  it.each([
    [{ url: "javascript:alert(1)" }, "url"],
    [{ url: "https://user:word@example.org/" }, "url"],
    [{ url: "photos.example.org" }, "url"],
    [{ permission: "perhaps" }, "permission"],
    [{ title: "two\nlines" }, "title"],
    [{ holder: "x".repeat(251) }, "holder"],
    [{ holder: 5 }, "holder"],
    [{ author: "x" }, "author"],
  ])("refuses %j by its field", (given, field) => {
    const checked = checkPictureCitation(given);
    expect(checked.ok ? [] : checked.issues.map((i) => i.path[0])).toEqual([field]);
  });

  it("says who holds it, or the words they ask for", () => {
    const full = {
      title: "Crates of strawberries",
      creator: "Bay Example",
      date: "About 1910",
      holder: "Example State Library",
      url: "https://photos.example.org/item/123",
    };
    expect(citedSource(full, source)).toEqual({
      line: "Source: Example State Library",
      entry: "Bay Example, Crates of strawberries, About 1910. Example State Library.",
      by: "Bay Example, About 1910",
      href: "https://photos.example.org/item/123",
    });
    const credited = citedSource(
      { ...full, credit: "Courtesy of the Example State Library." },
      source,
    );
    expect(credited?.line).toBe("Courtesy of the Example State Library.");
    expect(credited?.entry).toMatch(
      /Example State Library\. Courtesy of the Example State Library\.$/,
    );
  });

  it("names the site its page is on when nobody said who holds it, and nothing when nothing is known", () => {
    expect(citedSource({ url: "https://www.example.org/a" }, source)?.line).toBe(
      "Source: example.org",
    );
    expect(citedSource({ creator: "Bay Example" }, source)?.line).toBe("Source: Bay Example");
    expect(citedSource({ title: "Crates", permission: "unsure" }, source)).toBeUndefined();
    expect(citedSource({}, source)).toBeUndefined();
  });
});
