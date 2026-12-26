// @vitest-environment jsdom
// Usage statistics (T-151): the site's screen shows the counts by period,
// the most viewed items and searches as text, asks again for other days,
// and says plainly when the person doesn't manage the site.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Reply } from "../testing.fixtures";
import { Statistics, defaultSpan } from "./Statistics";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const RECORD = "11111111-1111-4111-8111-111111111111";
const PATH = `/api/sites/${SITE_1}/statistics`;

const reply = {
  from: "2026-01-01",
  to: "2026-12-21",
  unit: "month",
  periods: [
    {
      period: "2026-11-01",
      views: 120,
      downloads: 4,
      searches: 30,
      emptySearches: 2,
      scans: 6,
      pages: 40,
    },
    {
      period: "2026-12-01",
      views: 80,
      downloads: 1,
      searches: 12,
      emptySearches: 1,
      scans: 0,
      pages: 10,
    },
  ],
  totals: { views: 200, downloads: 5, searches: 42, emptySearches: 3, scans: 6, pages: 50 },
  topPages: [
    { address: "/", title: null, count: 30 },
    { address: "/about", title: "About <us>", count: 15 },
    { address: "/books", title: null, count: 5 },
  ],
  topItems: [{ recordId: RECORD, title: "Invented <storm> photograph", count: 50 }],
  topDownloads: [],
  topScans: [
    { recordId: RECORD, title: "Invented scanned label", count: 6 },
    // A sign's code (T-207r): a page by its address, or its name alone once it is taken down.
    { recordId: "page-1", title: "Invented depot", address: "/exhibits/depot", count: 5 },
    { recordId: "page-2", title: "Invented sheds", address: "", count: 4 },
  ],
  topSearches: [{ words: "galveston storm", count: 9 }],
  emptySearches: [{ words: "<script>", count: 1 }],
  referrers: [{ host: "news.example.com", count: 7 }],
};

function show(routes: Record<string, Reply>) {
  const sent = fakeServer(routes);
  const router = createMemoryRouter(
    [{ path: "sites/:siteId/statistics", element: <Statistics /> }],
    {
      initialEntries: [`/sites/${SITE_1}/statistics`],
    },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return sent;
}

describe("Statistics (T-151)", () => {
  it("starts with the months since a year ago", () => {
    expect(defaultSpan(Date.parse("2026-12-21T15:00:00Z"))).toEqual({
      from: "2026-01-01",
      to: "2026-12-21",
    });
  });

  it("shows the counts by month, the top items and searches, as text", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    show({ [`GET ${PATH}?from=2026-01-01&to=2026-12-21&unit=month`]: [200, reply] });
    expect(
      await screen.findByText(
        /200 item page views, 5 downloads, 42 searches, 3 that found nothing/,
      ),
    ).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "2026-11" })).toBeTruthy();
    // The home page, browse and the site's own pages (S-626), as text.
    expect(screen.getByText("Other pages viewed: 50. All pages together: 250.")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Other page views" })).toBeTruthy();
    expect(screen.getByText("Home page (/) · 30")).toBeTruthy();
    expect(screen.getByText("About <us> (/about) · 15")).toBeTruthy();
    expect(screen.getByText("/books · 5")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Invented <storm> photograph" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/${RECORD}`);
    expect(screen.getByText("<script> · 1")).toBeTruthy();
    expect(screen.getByText("news.example.com · 7")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Most downloaded items" })).toBeNull();
    // Label scans (T-166): the total, a column, and the labels scanned most.
    expect(screen.getByText("Label QR codes scanned: 6.")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Label scans" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Labels scanned most" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invented scanned label" })).toBeTruthy();
  });

  it("asks again for the days and unit chosen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    const user = userEvent.setup();
    const sent = show({
      [`GET ${PATH}?from=2026-01-01&to=2026-12-21&unit=month`]: [200, reply],
      [`GET ${PATH}?from=2026-12-01&to=2026-12-21&unit=day`]: [
        200,
        { ...reply, unit: "day", periods: [] },
      ],
    });
    await screen.findByText(/200 item page views/);
    const first = screen.getByLabelText(/First day/);
    await user.clear(first);
    await user.type(first, "2026-12-01");
    await user.click(screen.getByRole("button", { name: /Count by/ }));
    await user.click(await screen.findByRole("option", { name: "Day" }));
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(await screen.findByText("Nothing was counted in these days.")).toBeTruthy();
    expect(sent.some((s) => s.path.endsWith("from=2026-12-01&to=2026-12-21&unit=day"))).toBe(true);
  });

  it("says plainly when the person doesn't manage the site", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    show({
      [`GET ${PATH}?from=2026-01-01&to=2026-12-21&unit=month`]: [404, { error: "not_found" }],
    });
    expect(await screen.findByText(/you don't manage it/)).toBeTruthy();
  });
});
