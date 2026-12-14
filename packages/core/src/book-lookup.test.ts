// Book look-ups for copy cataloguing (T-149b, D-476): the query typed (an
// ISBN checked first, else title words), the one host asked, and what an
// answer gives the library-book form: plain text only, ISBNs checked,
// nothing guessed. Every book here is invented.
import { describe, expect, it } from "vitest";
import { bookFromOpenLibrary, bookLookupUrl, bookQuery, bookResults } from "./library-books.js";

describe("bookQuery", () => {
  it("takes a valid ISBN as ISBN-13, else title words", () => {
    expect(bookQuery("0-14-032872-6", "")).toEqual({ isbn: "9780140328721" });
    expect(bookQuery("0-14-032872-5", "")).toBeUndefined();
    expect(bookQuery("", "  An   invented  title ")).toEqual({ title: "An invented title" });
    expect(bookQuery(undefined, "x".repeat(201))).toBeUndefined();
    expect(bookQuery(undefined, "bad\u0000")).toBeUndefined();
    expect(bookQuery(undefined, undefined)).toBeUndefined();
  });
});

describe("bookLookupUrl", () => {
  it("asks Open Library over HTTPS, the ISBN or the words only", () => {
    expect(bookLookupUrl({ isbn: "9780140328721" }).href).toBe(
      "https://openlibrary.org/api/books?bibkeys=ISBN%3A9780140328721&format=json&jscmd=data",
    );
    const search = bookLookupUrl({ title: "Invented & title" });
    expect(search.origin).toBe("https://openlibrary.org");
    expect(search.pathname).toBe("/search.json");
    expect(search.searchParams.get("title")).toBe("Invented & title");
  });
});

describe("bookFromOpenLibrary", () => {
  const answer = {
    "ISBN:9780140328721": {
      title: "  Invented\u0007 Fox ",
      subtitle: "A tale",
      by_statement: "by Invented Author ; illustrated",
      authors: [{ name: "Invented Author" }, { name: "Invented Author" }, { url: "x" }],
      publishers: [{ name: "Invented Press" }, { name: "Other Press" }],
      publish_places: [{ name: "Invented City" }],
      publish_date: "June 1988",
      number_of_pages: 96,
      identifiers: { isbn_13: ["9780140328721", "9780140328722"], isbn_10: ["0140328726"] },
      classifications: {
        lc_classifications: ["PZ7.D150 Fan 1988"],
        dewey_decimal_class: ["823/.914"],
      },
      subjects: [{ name: "Foxes" }, { name: "Fiction" }],
    },
  };

  it("fills the form's fields from the answer, as text", () => {
    expect(bookFromOpenLibrary(answer, "9780140328721")).toEqual({
      title: "Invented Fox",
      fields: {
        subtitle: "A tale",
        authors: ["Invented Author"],
        statement_of_responsibility: "by Invented Author ; illustrated",
        publisher: "Invented Press ; Other Press",
        publication_place: "Invented City",
        publication_date: "1988",
        pages: "96 pages",
        isbn: ["9780140328721"],
        lc_call_number: "PZ7.D150 Fan 1988",
        dewey_number: "823.914",
        subjects: ["Foxes", "Fiction"],
      },
    });
  });

  it("gives nothing for another book, no title, or an answer of the wrong shape", () => {
    expect(bookFromOpenLibrary(answer, "9780000000002")).toBeUndefined();
    expect(
      bookFromOpenLibrary({ "ISBN:9780140328721": { title: " " } }, "9780140328721"),
    ).toBeUndefined();
    expect(bookFromOpenLibrary([], "9780140328721")).toBeUndefined();
    expect(bookFromOpenLibrary(null, "9780140328721")).toBeUndefined();
  });
});

describe("bookResults", () => {
  it("lists up to ten results, each ISBN checked", () => {
    const docs = Array.from({ length: 12 }, (_, i) => ({
      title: `Invented ${String(i)}`,
      subtitle: i === 0 ? "Part one" : undefined,
      author_name: ["Invented Writer"],
      first_publish_year: 1990 + i,
      publisher: ["Invented Press"],
      isbn: i === 0 ? ["bad", "0140328726"] : [],
    }));
    const results = bookResults({ docs: [{ nope: 1 }, ...docs] });
    expect(results).toHaveLength(9);
    expect(results[0]).toEqual({
      title: "Invented 0: Part one",
      authors: ["Invented Writer"],
      year: "1990",
      publisher: "Invented Press",
      isbn: "9780140328721",
    });
    expect(results[1]).not.toHaveProperty("isbn");
    expect(bookResults({})).toEqual([]);
  });
});
