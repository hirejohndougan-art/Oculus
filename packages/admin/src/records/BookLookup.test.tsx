// @vitest-environment jsdom
// Copy cataloguing a book (T-149b, D-476): the form is a book's when it has
// the ISBN and call number fields; filling copies only into empty fields
// unless asked to replace, lists into repeatable fields; the panel shows
// only when look-ups are on, shows what was found as text, and fills the
// form only when the cataloguer says so. Every book is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import { BookLookup, filledFrom, isBookForm } from "./BookLookup";
import type { FieldTemplate } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITE = "00000000-0000-4000-8000-000000000001";
const field = (key: string, label: string, repeatable = false) =>
  ({ key, label, kind: "text", repeatable, required: false, visibility: "public" }) as never;
const TEMPLATE = {
  key: "library-book",
  label: "Library book",
  appliesTo: ["object"],
  fields: [
    field("authors", "Authors", true),
    field("publisher", "Publisher"),
    field("isbn", "ISBN", true),
    field("lc_call_number", "LC call number"),
  ],
} as FieldTemplate;

const BOOK = {
  title: "Invented <i>Fox</i>",
  fields: {
    authors: ["Invented Author"],
    publisher: "Invented Press",
    isbn: ["9780140328721"],
    subjects: ["Not in this template"],
  },
};

describe("filledFrom", () => {
  it("knows a book's form", () => {
    expect(isBookForm(TEMPLATE)).toBe(true);
    expect(isBookForm({ ...TEMPLATE, fields: [field("isbn", "ISBN")] })).toBe(false);
    expect(isBookForm(undefined)).toBe(false);
  });

  it("fills only empty fields unless asked to replace, lists where the field repeats", () => {
    const current = { title: "Kept title", fields: { publisher: "Typed Press", authors: [""] } };
    expect(filledFrom(BOOK, TEMPLATE, current, false)).toEqual({
      title: "Kept title",
      fields: {
        publisher: "Typed Press",
        authors: ["Invented Author"],
        isbn: ["9780140328721"],
      },
    });
    expect(filledFrom(BOOK, TEMPLATE, current, true)).toEqual({
      title: "Invented <i>Fox</i>",
      fields: {
        publisher: "Invented Press",
        authors: ["Invented Author"],
        isbn: ["9780140328721"],
      },
    });
  });
});

function show(enabled: boolean, onFill = vi.fn()) {
  const sent = fakeServer({
    "GET /api/authority-lookup/sources": [200, { enabled, sources: [] }],
    "GET /api/book-lookup?isbn=0-14-032872-6": [200, { book: BOOK }],
  });
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <BookLookup siteId={SITE} template={TEMPLATE} onFill={onFill} />
    </QueryClientProvider>,
  );
  return { sent, onFill, ...utils };
}

describe("BookLookup", () => {
  it("shows nothing when look-ups are off", async () => {
    const { sent, container } = show(false);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(container.textContent).toBe("");
  });

  it("looks the ISBN up, shows what it found as text, and fills only when asked", async () => {
    const { onFill, container } = show(true);
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "ISBN" }), "0-14-032872-6");
    await user.click(screen.getByRole("button", { name: "Look up the ISBN" }));
    expect(await screen.findByText("Invented <i>Fox</i>")).toBeTruthy();
    expect(container.querySelector("i")).toBeNull();
    expect(screen.getByText("Invented Press")).toBeTruthy();
    expect(onFill).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Fill the form" }));
    expect(onFill).toHaveBeenCalledWith(BOOK, false);
    expect(screen.getByText("The form is filled in. Check it, then save.")).toBeTruthy();
  });

  it("asks the Library of Congress when chosen, and takes an old book with no ISBN whole", async () => {
    const onFill = vi.fn();
    const old = { title: "Invented atlas", fields: { publisher: "Invented Press" } };
    const sent = fakeServer({
      "GET /api/authority-lookup/sources": [200, { enabled: true, sources: [] }],
      "GET /api/book-lookup?title=atlas&source=loc": [
        200,
        { results: [{ title: "Invented atlas", authors: [], year: "1871", book: old }] },
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BookLookup siteId={SITE} template={TEMPLATE} onFill={onFill} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Where to look/ }));
    await user.click(await screen.findByRole("option", { name: "Library of Congress" }));
    await user.type(screen.getByRole("textbox", { name: "Title words" }), "atlas");
    await user.click(screen.getByRole("button", { name: "Search by title" }));
    await user.click(await screen.findByRole("button", { name: "Use this one" }));
    await user.click(screen.getByRole("button", { name: "Fill the form" }));
    expect(onFill).toHaveBeenCalledWith(old, false);
    expect(sent.filter((r) => r.path.startsWith("/api/book-lookup"))).toHaveLength(1);
  });

  it("looks up on Enter, as a barcode reader ends an ISBN, and never saves the record (S-1835)", async () => {
    const saved = vi.fn();
    const sent = fakeServer({
      "GET /api/authority-lookup/sources": [200, { enabled: true, sources: [] }],
      "GET /api/book-lookup?isbn=9780140328721": [200, { book: BOOK }],
      "GET /api/book-lookup?title=fox": [200, { results: [] }],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            saved();
          }}
        >
          <BookLookup siteId={SITE} template={TEMPLATE} onFill={vi.fn()} />
          <button type="submit">Save</button>
        </form>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "ISBN" }), "9780140328721{Enter}");
    expect(await screen.findByText("Invented <i>Fox</i>")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Title words" }), "fox{Enter}");
    expect(await screen.findByText(/No books found/)).toBeTruthy();
    expect(saved).not.toHaveBeenCalled();
    expect(sent.filter((r) => r.path.startsWith("/api/book-lookup"))).toHaveLength(2);
  });
});
