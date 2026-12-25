// @vitest-environment jsdom
// Visitors, heatmaps and Google Analytics (T-203): the report as text, the
// settings sent as chosen, the ID every site shares changed by system
// managers only, and a click map opened through the edit bar's pass.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Reply } from "../testing.fixtures";
import { Heatmaps } from "./Heatmaps";
import { InsightSettings } from "./InsightSettings";
import { Visitors, axisTop } from "./Visitors";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BASE = `/api/sites/${SITE_1}`;
const site = {
  counting: true,
  heatmaps: true,
  notice: "notice",
  words: null,
  keepDays: 400,
  googleId: null,
};
const report = {
  from: "2026-12-23",
  to: "2026-12-24",
  counting: true,
  totals: { visitors: 40, returning: 10, views: 90, clicks: 12, forms: 1 },
  previous: { visitors: 20, returning: 1, views: 100, clicks: 0, forms: 1 },
  daily: [
    { day: "2026-12-23", visitors: 15, views: 30 },
    { day: "2026-12-24", visitors: 25, views: 60 },
  ],
  pages: [
    { address: "/", title: null, count: 50 },
    { address: "/about", title: "About <us>", count: 40 },
  ],
  links: [{ kind: "email", target: "info@example.org", label: "Write to us", count: 12 }],
  forms: [],
  sources: [{ source: "", count: 30 }],
  campaigns: [],
  devices: [{ device: "phone", count: 40 }],
};

function show(element: React.ReactElement, routes: Record<string, Reply>) {
  const sent = fakeServer(routes);
  const router = createMemoryRouter([{ path: "sites/:siteId/*", element }], {
    initialEntries: [`/sites/${SITE_1}/statistics`],
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return sent;
}

describe("Visitors (T-203)", () => {
  it("shows the last 30 days against the days before, as text", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T15:00:00Z"));
    show(<Visitors />, { [`GET ${BASE}/insights?from=2026-11-25&to=2026-12-24`]: [200, report] });
    expect(await screen.findByText("Up 100% from the days before")).toBeTruthy();
    expect(screen.getByText("Down 10% from the days before")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByText("About <us>")).toBeTruthy();
    expect(screen.getByText("Address typed, bookmark or app")).toBeTruthy();
    expect(screen.getByText("Email address · info@example.org")).toBeTruthy();
    expect(screen.queryByText("Campaigns")).toBeNull();
  });

  it("says when nothing is counted, and when the site isn't theirs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T15:00:00Z"));
    const none = { visitors: 0, returning: 0, views: 0, clicks: 0, forms: 0 };
    const url = `GET ${BASE}/insights?from=2026-11-25&to=2026-12-24`;
    show(<Visitors />, { [url]: [200, { ...report, counting: false, totals: none }] });
    expect(await screen.findByText(/aren't being counted/)).toBeTruthy();
    expect(screen.getByText("No visits in these days.")).toBeTruthy();
    cleanup();
    show(<Visitors />, { [url]: [404, { error: "not_found" }] });
    expect(await screen.findByText(/you don't manage it/)).toBeTruthy();
  });

  it("gives the chart a round top that splits in four", () => {
    expect([0, 4, 5, 9, 15, 25, 130, 900].map(axisTop)).toEqual([4, 4, 8, 20, 20, 40, 200, 1000]);
  });
});

describe("the settings (T-203)", () => {
  const read = { site, everySite: null, mayChangeEverySite: true };

  it("saves the ID every site shares, and an additional one for this site", async () => {
    const user = userEvent.setup();
    const sent = show(<InsightSettings />, {
      [`GET ${BASE}/insight-settings`]: [200, { ...read, site: { ...site, counting: false } }],
      "PUT /api/system/google-analytics": [200, { everySite: "G-SHARED1234" }],
      [`PUT ${BASE}/insight-settings`]: [
        200,
        { ...read, site: { ...site, googleId: "G-SITE00001" }, everySite: "G-SHARED1234" },
      ],
    });
    await user.type(await screen.findByLabelText("Measurement ID"), "g-shared1234");
    await user.click(screen.getByRole("button", { name: "Save for every site" }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>("Measurement ID").value).toBe("G-SHARED1234");
    });
    await user.type(screen.getByLabelText(/Additional Google Analytics ID/), "G-SITE00001");
    await user.click(screen.getByLabelText("Count visitors and clicks in Oculus"));
    await user.click(screen.getByRole("button", { name: "Save for this site" }));
    await waitFor(() => {
      expect(screen.getAllByText(/Public pages follow within a minute/).length).toBe(2);
    });
    const bodies = JSON.stringify(sent);
    expect(bodies).toContain("g-shared1234");
    expect(bodies).toContain("G-SITE00001");
  });

  it("shows a site manager the shared ID without letting them change it", async () => {
    show(<InsightSettings />, {
      [`GET ${BASE}/insight-settings`]: [
        200,
        { site, everySite: "G-SHARED1234", mayChangeEverySite: false },
      ],
    });
    expect(await screen.findByText(/In use: G-SHARED1234/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save for every site" })).toBeNull();
  });

  it("asks before deleting what was counted", async () => {
    const user = userEvent.setup();
    show(<InsightSettings />, {
      [`GET ${BASE}/insight-settings`]: [200, read],
      [`DELETE ${BASE}/insights`]: [200, { erased: true }],
    });
    await user.click(await screen.findByRole("button", { name: "Delete everything counted" }));
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    expect(await screen.findByText("Deleted.")).toBeTruthy();
  });
});

describe("Heatmaps (T-203)", () => {
  it("opens a page's map with the edit bar's pass, for the device asked for", async () => {
    const user = userEvent.setup();
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const link = "https://archive.example.org/site/editor?pass=abc&to=%2Fsite%2Fheatmap";
    const sent = show(<Heatmaps />, {
      [`GET ${BASE}/heatmaps`]: [
        200,
        { pages: [{ address: "/about", title: "About us", count: 9 }] },
      ],
      [`GET ${BASE}/insight-settings`]: [200, { site, everySite: null, mayChangeEverySite: false }],
      [`POST ${BASE}/editor-pass`]: [200, { url: link }],
    });
    await user.click(
      await screen.findByRole("button", { name: "About us: open the map for Phone" }),
    );
    await waitFor(() => {
      expect(tab.location.href).toBe(link);
    });
    expect(JSON.stringify(sent)).toContain("/site/heatmap/phone/about");
  });
});
