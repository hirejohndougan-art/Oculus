// The book view of an item's pictures on the public item page (T-157d): the
// spreads (the first page alone, then two side by side), Previous and Next,
// going to a page, the small pages with the current ones marked, the words
// looked for opening at their page and linking to theirs, and the plain
// gallery's link to it. Every record here is invented.
import { describe, expect, it } from "vitest";
import type { PublicItemView } from "./public-api.js";
import { DEFAULT_LOOK, bookSpread, itemPage } from "./public-pages.js";

const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
const fileId = (n: number) => `1b0e0c4a-1111-4222-8333-${String(n).padStart(12, "0")}`;
const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };

function view(pages: number, extra: Partial<PublicItemView> = {}): PublicItemView {
  return {
    id: `https://archive.example.org/records/${recordId}`,
    recordId,
    dublinCore: { title: ["An invented ferry ledger"] },
    files: Array.from({ length: pages }, (_, i) => ({
      id: fileId(i + 1),
      url: `/records/${recordId}/files/${fileId(i + 1)}`,
      size: 10,
      mediaType: "image/jpeg",
      image: {
        service: `/records/${recordId}/files/${fileId(i + 1)}/iiif`,
        width: 800,
        height: 1000,
        tileWidth: 512,
        scaleFactors: [1, 2],
        sizes: [
          { width: 80, height: 100 },
          { width: 800, height: 1000 },
        ],
      },
    })),
    ...extra,
  };
}

const page = (v: PublicItemView) => itemPage(look, v).body;

describe("the book view (T-157d)", () => {
  it("shows the first page alone, then two pages side by side", () => {
    expect(bookSpread(0, 5)).toEqual([0]);
    expect(bookSpread(1, 5)).toEqual([1, 2]);
    expect(bookSpread(2, 5)).toEqual([1, 2]);
    expect(bookSpread(3, 5)).toEqual([3, 4]);
    expect(bookSpread(4, 4)).toEqual([3]);
    expect(bookSpread(99, 4)).toEqual([3]);
    expect(bookSpread(-1, 4)).toEqual([0]);
    expect(bookSpread(0, 0)).toEqual([]);
  });

  it("offers the book view from the pictures, for several pictures only", () => {
    expect(page(view(3))).toMatch(
      new RegExp(`href="/records/${recordId}\\?book=1"\\s*>\\s*Read as a book`),
    );
    expect(page(view(1))).not.toContain("Read as a book");
    // One picture asked as a book is the plain picture.
    expect(page(view(1, { book: 1 }))).not.toContain("item-book");
  });

  it("draws a spread with its pages, the way around it, and every page to choose", () => {
    const body = page(view(5, { book: 3 }));
    expect(body).toContain('class="item-book"');
    expect(body).not.toContain('class="item-images"');
    expect(body).toContain("Pages 2–3 of 5");
    const figures = [...body.matchAll(/<figure class="zoom book-page" data-original="([^"]+)"/g)];
    expect(figures.map((m) => m[1])).toEqual([
      `/records/${recordId}/files/${fileId(2)}`,
      `/records/${recordId}/files/${fileId(3)}`,
    ]);
    expect(body).toContain('alt="An invented ferry ledger, image 2 of 5"');
    expect(body).toContain("<figcaption>Page 3 of 5</figcaption>");
    expect(body).toMatch(/rel="prev" href="\/records\/[^"]+\?book=1"/);
    expect(body).toMatch(/rel="next" href="\/records\/[^"]+\?book=4"/);
    // Go to a page, with no script.
    expect(body).toMatch(
      /<form class="book-go" method="get" action="\/records\/[^"]+">[\s\S]*name="book"[\s\S]*max="5"[\s\S]*value="2"/,
    );
    // The small pages: the shown ones marked current.
    const current = [
      ...body.matchAll(/href="([^"]+)"\s+aria-label="Page (\d) of 5"\s+aria-current="page"/g),
    ];
    expect(current.map((m) => m[2])).toEqual(["2", "3"]);
    expect(body).toContain(`<a href="/records/${recordId}">Back to the pictures</a>`);
    // The first spread has no Previous, the last no Next.
    expect(page(view(5, { book: 1 }))).not.toContain('rel="prev"');
    expect(page(view(5, { book: 5 }))).not.toContain('rel="next"');
    expect(page(view(5, { book: 5 }))).toContain("Pages 4–5 of 5");
  });

  it("opens at the page of the first word found, and links each place to its page", () => {
    const body = page(
      view(5, {
        book: "found",
        pageTexts: [{ fileId: fileId(4), page: 1, text: "Ferry ledger", machine: true }],
        wordHits: {
          query: "ferry",
          hits: [
            { fileId: fileId(4), box: [0.1, 0.1, 0.2, 0.05], word: "Ferry" },
            { fileId: fileId(1), box: [0.1, 0.5, 0.2, 0.05], word: "ferry" },
          ],
        },
      }),
    );
    expect(body).toContain("Pages 4–5 of 5");
    expect(body).toContain(`href="/records/${recordId}?book=4&amp;q=ferry">Ferry, picture 4</a>`);
    expect(body).toContain(`href="/records/${recordId}?book=1&amp;q=ferry">ferry, picture 1</a>`);
    // Moving through the book keeps the words; a new search opens at its first place.
    expect(body).toMatch(/rel="prev" href="\/records\/[^"]+\?book=3&amp;q=ferry"/);
    expect(body).toContain('<input type="hidden" name="book" value="found" />');
    expect(body).toContain("/site/tags.js");
  });
});
