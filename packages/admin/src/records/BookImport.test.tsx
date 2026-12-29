// @vitest-environment jsdom
// MARC import of books in the admin (T-149c, D-477): a book's form offered
// first, the file checked and the report shown as text, then imported as
// drafts with the refused records skipped, each made record linked.
// Every book is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, holdAnswers, me } from "../testing.fixtures";
import { BookImport } from "./BookImport";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BOOK_ID = "11111111-1111-4111-8111-111111111111";
const site = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented",
  organizationName: "Org",
};
const field = (key: string) => ({ key, label: key, kind: "text", repeatable: false });
const templates = [
  {
    key: "spectrum",
    version: 1,
    template: { key: "spectrum", label: "Spectrum object", appliesTo: ["object"], fields: [] },
  },
  {
    key: "library-book",
    version: 1,
    template: {
      key: "library-book",
      label: "Library book (MARC 21)",
      appliesTo: ["object"],
      fields: [field("isbn"), field("lc_call_number")],
    },
  },
];

describe("BookImport", () => {
  it("checks the file, shows the report, and imports the books as drafts", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([site])],
      "GET /api/templates": [200, { templates }],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "POST /api/book-imports/plan?template=library-book": [
        200,
        {
          wouldCreate: 1,
          refused: 1,
          recordCount: 2,
          rows: [
            { record: 1, status: "create", title: "Invented <b>Book</b>", problems: [] },
            { record: 2, status: "refused", problems: ["It has no title (MARC 245)."] },
          ],
        },
      ],
      "POST /api/book-imports?template=library-book&skipRefused=1": [
        201,
        { created: 1, skippedRefused: 1, records: [{ record: 1, recordId: BOOK_ID }] },
      ],
    });
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <BookImport siteId={SITE_1} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect((await screen.findAllByText("Library book (MARC 21)")).length).toBeGreaterThan(0);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, new File(["<collection/>"], "books.xml", { type: "text/xml" }));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("1 book would be made; 1 record refused.")).toBeTruthy();
    expect(screen.getByText("Invented <b>Book</b>")).toBeTruthy();
    expect(container.querySelector("ol b")).toBeNull();
    expect(screen.getByText(/It has no title/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Import 1 book as a draft" }));
    const link = await screen.findByRole("link", { name: "Record 1: made" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${BOOK_ID}`);
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "POST").map((s) => s.path)).toEqual([
        "/api/book-imports/plan?template=library-book",
        "/api/book-imports?template=library-book&skipRefused=1",
      ]);
    });
  });

  it("asks before importing a file again that was imported here before (S-1461)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([site])],
      "GET /api/templates": [200, { templates }],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "POST /api/book-imports/plan?template=library-book": [
        200,
        {
          wouldCreate: 2,
          refused: 0,
          recordCount: 2,
          rows: [{ record: 1, status: "create", title: "Invented", problems: [] }],
          alreadySaved: { lastSavedAt: "2026-12-27T10:00:00.000Z", created: 1 },
        },
      ],
      "POST /api/book-imports?template=library-book&again=1": [
        201,
        { created: 1, skippedRefused: 0, records: [{ record: 1, recordId: BOOK_ID }] },
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <BookImport siteId={SITE_1} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findAllByText("Library book (MARC 21)");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, new File(["<collection/>"], "books.xml", { type: "text/xml" }));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/saved as drafts here before/)).toBeTruthy();
    const go = screen.getByRole<HTMLButtonElement>("button", { name: /^Import 2 books/ });
    expect(go.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Yes, save it again" }));
    await userEvent.click(go);
    await screen.findByRole("link", { name: "Record 1: made" });
    expect(sent.at(-1)?.path).toBe("/api/book-imports?template=library-book&again=1");
  });

  it("keeps the file and the template still while it checks, and says when there are too many (S-1834)", async () => {
    fakeServer({
      "GET /api/me": [200, me([site])],
      "GET /api/templates": [200, { templates }],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "POST /api/book-imports/plan?template=library-book": [
        200,
        {
          wouldCreate: 600,
          refused: 0,
          recordCount: 600,
          rows: [{ record: 1, status: "create", title: "Invented", problems: [] }],
        },
      ],
      "POST /api/book-imports?template=library-book": [
        413,
        { error: "too_many_records", max: 500, wouldCreate: 600 },
      ],
    });
    const release = holdAnswers("/plan");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <BookImport siteId={SITE_1} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findAllByText("Library book (MARC 21)");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, new File(["<collection/>"], "books.xml", { type: "text/xml" }));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    const still = () => [
      screen.getByRole<HTMLButtonElement>("button", { name: /Library book/ }).disabled,
      screen.getByRole<HTMLButtonElement>("button", { name: /Choose/ }).disabled,
    ];
    expect(still()).toEqual([true, true]);
    release();
    await userEvent.click(await screen.findByRole("button", { name: /^Import 600 books/ }));
    expect(await screen.findByText(/at most 500 books/)).toBeTruthy();
    expect(still()).toEqual([false, false]);
  });
});
