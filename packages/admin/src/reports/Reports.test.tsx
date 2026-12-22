// @vitest-environment jsdom
// Reports (T-143c, D-326): build a report over one record type, run it and
// see the rows as text, download it as CSV by POST with the CSRF token and
// the working site, and keep it under a name (shared or not); open and delete
// saved ones.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1, TEMPLATES_REPLY, TYPES_REPLY } from "../records/records.fixtures";
import { currentCsrfToken } from "../api";
import { REPORT_OTHER_SOURCES, REPORT_SOURCE_FIELDS } from "@oculus/core";
import { REPORT_OTHER_SOURCE_COLUMNS } from "./Reports";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REPORT_ID = "33333333-3333-4333-8333-333333333333";
const SAVED = {
  id: REPORT_ID,
  name: "Lanterns in poor shape",
  definition: {
    recordType: "lantern",
    columns: ["title", "condition"],
    filters: [{ column: "condition", op: "is", value: "poor" }],
    sort: { column: "title", direction: "asc" },
  },
  version: 2,
  mine: true,
  sharedSiteId: null,
};

function server(saved: unknown[] = [], mayKeepForOrganization = false) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/reports/saved": [200, { reports: saved, mayKeepForOrganization }],
    "POST /api/reports/run": [
      200,
      {
        columns: [
          { key: "title", label: "Title" },
          { key: "condition", label: "Condition" },
        ],
        rows: [["Invented <img src=x onerror=alert(1)>", "Poor"]],
        groups: [{ value: "Poor", count: 1 }],
        total: 1,
        rowsCut: false,
        truncated: false,
      },
    ],
    [`PUT /api/reports/saved/${REPORT_ID}`]: [200, { report: { ...SAVED, version: 3 } }],
    [`DELETE /api/reports/saved/${REPORT_ID}?version=2`]: [204, undefined],
  });
}

async function chooseType(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /Records of the type/ }));
  await user.click(await screen.findByRole("option", { name: "Lantern" }));
}

describe("Reports", () => {
  it("builds and runs a report, showing record text as text", async () => {
    const sent = server();
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/reports`);
    expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeTruthy();
    expect(await screen.findByText("None yet. Build one below and save it.")).toBeTruthy();
    await chooseType(user);
    await user.click(await screen.findByRole("checkbox", { name: /Condition/ }));
    await user.click(screen.getByRole("button", { name: "Add a filter" }));
    await user.type(screen.getByRole("textbox", { name: "Value" }), "lamp");
    await user.click(screen.getByRole("button", { name: "Run the report" }));
    expect(await screen.findByText("Invented <img src=x onerror=alert(1)>")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "1 record" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Counts" })).getByText("Poor: 1")).toBeTruthy();
    const run = sent.find((s) => s.method === "POST" && s.path === "/api/reports/run");
    expect(run?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(run?.body).toEqual({
      definition: {
        recordType: "lantern",
        columns: ["title", "condition"],
        filters: [{ column: "title", op: "contains", value: "lamp" }],
      },
    });
  });

  it("downloads CSV by POST with the token and the site, never by GET", async () => {
    const sent = server();
    const created = vi.fn(() => "blob:report");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }),
    );
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/reports`);
    await chooseType(user);
    // The fake answers JSON for any route it knows; the screen only needs a body.
    await user.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.path === "/api/reports/run?format=csv")).toBe(true);
    });
    const csv = sent.find((s) => s.path === "/api/reports/run?format=csv");
    expect(csv?.method).toBe("POST");
    expect(csv?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(csv?.headers["x-oculus-csrf"]).toBe(currentCsrfToken());
    expect(currentCsrfToken()).toBeTruthy();
    expect(csv?.body).toEqual({
      definition: { recordType: "lantern", columns: ["title"], filters: [] },
    });
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Invented lanterns");
    await user.click(screen.getByRole("button", { name: "Download as PDF" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.path === "/api/reports/run?format=pdf")).toBe(true);
    });
    const pdf = sent.find((s) => s.path === "/api/reports/run?format=pdf");
    expect(pdf?.method).toBe("POST");
    expect(pdf?.body).toEqual({
      definition: { recordType: "lantern", columns: ["title"], filters: [] },
      title: "Invented lanterns",
    });
  });

  const OURS = { ...SAVED, mine: false, organization: true, mayChange: true };

  it("lets those who manage templates change the organization's report (S-489)", async () => {
    const sent = server([OURS], true);
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/reports`);
    expect(await screen.findByText(/for the whole organization/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open Lanterns in poor shape" }));
    expect(screen.queryByRole("checkbox", { name: /Share with/ })).toBeNull();
    // Kept for oneself instead, it is a new report, never the organization's taken over.
    await user.click(screen.getByRole("checkbox", { name: /whole organization/ }));
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save the report" })).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: /whole organization/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved for the whole organization.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe(`/api/reports/saved/${REPORT_ID}`);
    expect(put?.body).toMatchObject({ organization: true, shared: false, expectedVersion: 2 });
  });

  it("gives other staff the organization's report to open and copy only (S-489)", async () => {
    server([{ ...OURS, mayChange: false }]);
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/reports`);
    await user.click(await screen.findByRole("button", { name: "Open Lanterns in poor shape" }));
    expect(screen.queryByRole("button", { name: "Delete Lanterns in poor shape" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /whole organization/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Save the report" })).toBeTruthy();
  });

  it("opens, saves and deletes a saved report", async () => {
    const sent = server([SAVED]);
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/reports`);
    await user.click(await screen.findByRole("button", { name: "Open Lanterns in poor shape" }));
    expect(
      await screen.findByRole("heading", { name: "Report: Lanterns in poor shape" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: /Share with/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Saved, and shared with/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe(`/api/reports/saved/${REPORT_ID}`);
    expect(put?.body).toEqual({
      name: "Lanterns in poor shape",
      definition: SAVED.definition,
      shared: true,
      expectedVersion: 2,
    });
    await user.click(screen.getByRole("button", { name: "Delete Lanterns in poor shape" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });

  it("runs a report over loans: no record type, the source's own columns (T-143d)", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/reports`);
    await user.click(await screen.findByRole("button", { name: /Each row is/ }));
    await user.click(await screen.findByRole("option", { name: "A loan" }));
    expect(screen.queryByRole("button", { name: /Records of the type/ })).toBeNull();
    expect(screen.getByText(/amounts of money show only with Finances/)).toBeTruthy();
    await user.click(await screen.findByRole("checkbox", { name: /Purpose/ }));
    await user.click(screen.getByRole("button", { name: "Run the report" }));
    expect(await screen.findByRole("heading", { name: "1 row" })).toBeTruthy();
    const run = sent.find((s) => s.method === "POST" && s.path === "/api/reports/run");
    expect(run?.body).toEqual({
      definition: {
        source: "loans",
        recordType: "",
        columns: ["title", "direction", "agent", "purpose"],
        filters: [],
      },
    });
  });

  it("offers the same columns per source as core's report runner", () => {
    for (const source of REPORT_OTHER_SOURCES) {
      expect(REPORT_OTHER_SOURCE_COLUMNS[source]).toEqual(
        REPORT_SOURCE_FIELDS[source].map((f) => ({ key: f.key, label: f.label })),
      );
    }
  });
});
