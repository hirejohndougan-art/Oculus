// @vitest-environment jsdom
// Settings › Collection profiles (T-177, D-481): a System settings tab where a
// system manager chooses ready-made profiles; choosing only adds. Everything
// is invented.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyBody, type ProfileRow } from "./Profiles";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org",
};

const ROWS: ProfileRow[] = [
  {
    key: "local-history",
    label: "Local history",
    description: "A historical society or local archive.",
    state: "applied",
    templates: ["dacs-archival-unit"],
    recordTypes: [{ key: "object", label: "Museum object" }],
  },
  {
    key: "fine-art",
    label: "Fine art",
    description: "An art museum or gallery.",
    state: "not_applied",
    templates: ["fine-art-object"],
    recordTypes: [{ key: "artwork", label: "Work of art" }],
  },
  {
    key: "natural-history",
    label: "Natural history",
    description: "Plants, animals, fossils and minerals.",
    state: "partly",
    templates: ["natural-history-specimen"],
    recordTypes: [{ key: "specimen", label: "Specimen" }],
  },
];

function server(view: Reply, extra: Record<string, Reply> = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/profiles": view,
    ...extra,
  });
}

describe("Settings › Collection profiles", () => {
  it("lists the profiles with how far each is added, the usual choice marked", async () => {
    server([200, { default: "local-history", profiles: ROWS }]);
    renderAt("/settings/profiles");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(
      within(tabs).getByRole("tab", { name: "Collection profiles" }).getAttribute("href"),
    ).toBe("/settings/profiles");
    expect(await screen.findByText(/Fine art/)).toBeTruthy();
    expect(screen.getByText(/the usual choice for a historical society/)).toBeTruthy();
    expect(screen.getByText(/all added/)).toBeTruthy();
    expect(screen.getByText(/partly added/)).toBeTruthy();
    expect(screen.getByText(/not added/)).toBeTruthy();
  });

  it("adds the profiles chosen, in the screen's order, and says nothing was changed", async () => {
    const sent = server([200, { default: "local-history", profiles: ROWS }], {
      "POST /api/profiles": [
        201,
        {
          createdTemplates: ["fine-art-object"],
          keptTemplates: ["place-authority"],
          createdRecordTypes: ["artwork"],
          keptRecordTypes: [],
        },
      ],
    });
    renderAt("/settings/profiles");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Natural history/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Fine art/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add the chosen profiles" }));
    expect(await screen.findByText(/Added 1 template and 1 record type/)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({
      profiles: ["fine-art", "natural-history"],
    });
  });

  it("shows the working stages a profile offers, and says when they were added (S-483)", async () => {
    const rows: ProfileRow[] = [
      {
        key: "local-history",
        label: "Local history",
        description: "A historical society or local archive.",
        state: "partly",
        templates: ["dacs-archival-unit"],
        recordTypes: [{ key: "object", label: "Museum object" }],
        stageSets: [
          {
            key: "small-museum-photography",
            label: "Small museum photography",
            stages: ["Needs photography", "Photographed"],
            kindHasSet: true,
          },
          {
            key: "archival-processing",
            label: "Archival processing",
            stages: ["Accessioned", "Arranged"],
            kindHasSet: false,
          },
        ],
      },
    ];
    server([200, { default: "local-history", profiles: rows }], {
      "POST /api/profiles": [
        201,
        {
          createdTemplates: [],
          keptTemplates: [],
          createdRecordTypes: [],
          keptRecordTypes: [],
          createdStageSets: ["archival-processing"],
          keptStageSets: ["small-museum-photography"],
        },
      ],
    });
    renderAt("/settings/profiles");
    expect(
      await screen.findByText("Working stages: Archival processing (Accessioned → Arranged)."),
    ).toBeTruthy();
    expect(
      screen.getByText(/Small museum photography .*this kind of record has working stages already/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Local history/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add the chosen profiles" }));
    expect(await screen.findByText(/1 set of working stages added\./)).toBeTruthy();
  });

  it("shows the reports a profile brings, and says which were added or left out (S-489)", async () => {
    const rows = [
      {
        ...ROWS[2],
        reports: [
          { key: "specimens-by-family", name: "Specimens by family", has: true },
          { key: "type-specimens", name: "Type specimens", has: false },
        ],
      },
    ];
    server([200, { default: "local-history", profiles: rows }], {
      "POST /api/profiles": [
        201,
        {
          createdTemplates: [],
          keptTemplates: [],
          createdRecordTypes: [],
          keptRecordTypes: [],
          createdReports: ["type-specimens"],
          unfitReports: ["specimens-by-family"],
        },
      ],
    });
    renderAt("/settings/profiles");
    expect(
      await screen.findByText(
        "Reports for all staff: Specimens by family (you have it), Type specimens.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Natural history/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add the chosen profiles" }));
    expect(await screen.findByText(/1 report added to the Reports page\./)).toBeTruthy();
    expect(
      screen.getByText(/1 report was left out: your own form doesn't have every field it uses\./),
    ).toBeTruthy();
  });

  it("sends nothing until a profile is chosen", async () => {
    const sent = server([200, { default: "local-history", profiles: ROWS }]);
    renderAt("/settings/profiles");
    const button = await screen.findByRole("button", { name: "Add the chosen profiles" });
    fireEvent.click(button);
    expect(sent.some((r) => r.method === "POST")).toBe(false);
  });

  it("builds the body from the chosen keys only", () => {
    expect(applyBody(ROWS, new Set(["natural-history", "nope"]))).toEqual({
      profiles: ["natural-history"],
    });
  });
});
