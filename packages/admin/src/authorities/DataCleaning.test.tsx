// @vitest-environment jsdom
// Data Cleaning (T-138e1, D-298): LC terms with no URI and link labels that
// differ, for the working site, each linking to a record to fix; text shown
// as text; the report chosen sent as the list's query.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1, RECORD_ID } from "../records/records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT_ID = "22222222-2222-4222-8222-222222222222";

function server() {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/data-cleaning?report=terms&limit=50": [
      200,
      {
        report: "terms",
        total: 1,
        next: null,
        entries: [
          {
            vocabulary: "lcsh",
            label: "Railroads <img src=x onerror=alert(1)>",
            uses: 3,
            records: 2,
            sampleRecordId: RECORD_ID,
            sampleTitle: "Invented lantern",
          },
        ],
      },
    ],
    "GET /api/data-cleaning?report=labels&limit=50": [
      200,
      {
        report: "labels",
        total: 1,
        next: null,
        entries: [
          {
            recordId: RECORD_ID,
            title: "Invented lantern",
            field: "creator",
            label: "A. Teller",
            linkedRecordId: AGENT_ID,
            linkedTitle: "Invented Ada Teller",
          },
        ],
      },
    ],
  });
}

describe("Data cleaning", () => {
  it("lists LC headings with no address, then link labels that differ", async () => {
    const sent = server();
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/data-cleaning`);
    expect(await screen.findByRole("heading", { level: 1, name: "Data cleaning" })).toBeTruthy();
    const heading = await screen.findByText("Railroads <img src=x onerror=alert(1)>");
    const row = heading.closest("tr") as HTMLElement;
    expect(within(row).getByText("LC Subject Headings")).toBeTruthy();
    expect(within(row).getByText("3 times on 2 records")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "Invented lantern" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${RECORD_ID}`,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(
      sent.find((s) => s.path.startsWith("/api/data-cleaning"))?.headers["x-oculus-site"],
    ).toBe(SITE_1);
    await user.click(screen.getByRole("button", { name: /Show/ }));
    await user.click(
      await screen.findByRole("option", { name: "Link labels that differ from the name" }),
    );
    const linked = await screen.findByRole("link", { name: "Invented Ada Teller" });
    expect(linked.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${AGENT_ID}`);
    expect(screen.getByText("A. Teller")).toBeTruthy();
  });
});
