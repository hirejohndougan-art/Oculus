// @vitest-environment jsdom
// A record's "TK and BC Labels" panel (T-173d): the Labels shown in order
// with their community and the community's wording in its language; an
// editor adds one and removes one, the whole list sent each time; hidden
// from someone who can't change a record that has none. Every name is
// invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { CulturalLabelsPanel } from "./CulturalLabelsPanel";

const RECORD = "00000000-0000-4000-8000-0000000000b4";
const PATH = `/api/records/${RECORD}/cultural-labels`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <CulturalLabelsPanel siteId={SITE_1} recordId={RECORD} />
    </QueryClientProvider>,
  );
}

const SEASONAL = {
  code: "tk_seasonal",
  family: "tk",
  name: "TK Seasonal",
  abbreviation: "TK S",
  community: "Invented River People",
  text: "Winter only.",
  language: "en",
  projectId: null,
};
const NOTICE = {
  code: "notice_tk",
  family: "notice",
  name: "TK Notice",
  abbreviation: "",
  community: "",
  text: "",
  language: null,
  projectId: null,
};
const view = (labels: unknown[], canChange: boolean) => ({
  recordId: RECORD,
  labels,
  setAt: labels.length === 0 ? null : "2026-12-14T12:00:00.000Z",
  canChange,
});

describe("CulturalLabelsPanel (T-173d)", () => {
  it("adds a Label and removes one, sending the whole list", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view([SEASONAL], true)],
      [`PUT ${PATH}`]: (s) => {
        const labels = (s.body as { labels: { code: string }[] }).labels;
        return [
          200,
          view(
            labels.map((l) => (l.code === "notice_tk" ? NOTICE : SEASONAL)),
            true,
          ),
        ];
      },
    });
    const user = userEvent.setup();
    show();
    expect(await screen.findByText("TK Seasonal (TK S)")).toBeTruthy();
    expect(screen.getByText("Winter only.").getAttribute("lang")).toBe("en");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Label or Notice" }),
      "notice_tk",
    );
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("button", { name: "Remove TK Notice" })).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts[0]?.body).toEqual({
      labels: [
        {
          code: "tk_seasonal",
          community: "Invented River People",
          text: "Winter only.",
          language: "en",
          projectId: null,
        },
        { code: "notice_tk", community: "", text: "", language: null, projectId: null },
      ],
    });
    await user.click(screen.getByRole("button", { name: "Remove TK Seasonal" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")[1]?.body).toEqual({
      labels: [{ code: "notice_tk", community: "", text: "", language: null, projectId: null }],
    });
  });

  it("is hidden from someone who can't change a record that has none, and read-only otherwise", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view([], false)] });
    const { container } = show();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container.textContent).toBe("");
    cleanup();
    fakeServer({ [`GET ${PATH}`]: [200, view([SEASONAL], false)] });
    show();
    expect(await screen.findByText("TK Seasonal (TK S)")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
