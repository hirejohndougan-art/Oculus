// @vitest-environment jsdom
// The site's assessment report (S-1989): one missed answer after a choice
// leaves the choices there to be tried again; someone who may not read the
// site's whole catalog sees nothing. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, type Reply } from "../testing.fixtures";
import { AssessmentReport } from "./Assessments";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EMPTY = {
  rows: [],
  totals: { assessed: 0, linearFeet: 0, items: 0 },
  withValuation: false,
  more: false,
};

function show(routes: Record<string, Reply>) {
  fakeServer(routes);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AssessmentReport siteId={SITE_1} siteName="Invented site" />
    </QueryClientProvider>,
  );
}

describe("the assessment report", () => {
  it("keeps its choices when one answer is missed", async () => {
    show({
      "GET /api/assessments/report": [200, EMPTY],
      "GET /api/assessments/report?priority=high": [429, { error: "rate_limited" }],
    });
    await userEvent.click(await screen.findByRole("button", { name: /Priority/ }));
    await userEvent.click(await screen.findByRole("option", { name: "High" }));
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Priority/ })).toBeTruthy();
  });

  it("shows nothing to someone who may not read it", async () => {
    const { container } = show({
      "GET /api/assessments/report": [403, { error: "not_permitted" }],
    });
    await waitFor(() => {
      expect(container.textContent).toBe("");
    });
  });
});
