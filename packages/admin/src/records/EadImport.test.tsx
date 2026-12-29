// @vitest-environment jsdom
// Import a finding aid (T-059c4): the link only for people who may make
// units, checking a file (the dry run) with the template and options in the
// query and the file as the body, the report (blocked units, staff-only
// units, earlier imports needing "as a new copy"), importing, and file text
// shown as text, never markup.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  holdAnswers,
  me,
  openAddMenu,
  renderAt,
  SITE_1,
  type Reply,
} from "../testing.fixtures";
import { A1, TEMPLATE } from "./records.fixtures";
import type { DryRun } from "./EadImport";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const UNIT_TEMPLATE = {
  ...TEMPLATE,
  key: "t-unit",
  label: "Archival unit",
  appliesTo: ["archival_unit"],
};
const TOP = "33333333-3333-4333-8333-333333333333";

const REPORT: DryRun = {
  report: {
    version: "ead2002",
    fileId: "example-0001",
    unitCount: 3,
    byLevel: { fonds: 1, series: 1, file: 1 },
    unmapped: [
      { path: "/ead/archdesc/odd", code: "x", message: "An <img src=x onerror=alert(1)> note" },
    ],
    levelChanges: [{ path: "/units/top", from: "collection", to: "fonds" }],
    warnings: [{ path: "/units/0", code: "no_title", message: "This unit has no title." }],
    names: [{ label: "Example family", units: 2 }],
    omitted: 0,
    staffOnlyUnits: 1,
    blocked: false,
  },
  units: [],
  earlier: [],
};

function server(
  routes: Record<string, Reply | ((s: never) => Reply)> = {},
  kinds = ["archival_unit"],
) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: kinds, review: false }],
    "GET /api/templates": [
      200,
      { templates: [{ key: "t-unit", version: 1, template: UNIT_TEMPLATE }] },
    ],
    "GET /api/identifier-types": [
      200,
      { identifierTypes: [{ key: "legacy_code", label: "Legacy code" }] },
    ],
    "GET /api/records?limit=25": [200, { records: [], next: null }],
    ...routes,
  });
}

async function chooseFileAndTemplate() {
  const input = await waitFor(() => {
    const found = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (found === null) throw new Error("no file input");
    return found;
  });
  await userEvent.upload(input, new File(["<ead/>"], "guide.xml", { type: "text/xml" }));
  await userEvent.click(screen.getByRole("button", { name: /Template for the units/ }));
  await userEvent.click(await screen.findByRole("option", { name: "Archival unit" }));
}

describe("Import a finding aid", () => {
  it("is linked only for people who may make archival units", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    // In the top bar's Add menu (T-204a).
    await openAddMenu();
    expect(await screen.findByRole("menuitem", { name: "Import a finding aid" })).toBeTruthy();
    cleanup();
    server({}, ["object"]);
    renderAt(`/sites/${SITE_1}`);
    await openAddMenu();
    expect(screen.queryByRole("menuitem", { name: "Import a finding aid" })).toBeNull();
  });

  it("checks the file, shows the report as text, then imports it", async () => {
    const sent = server({
      "POST /api/ead-imports/plan?template=t-unit&fillMissing=1": [200, REPORT],
      "POST /api/ead-imports?template=t-unit&fillMissing=1": [
        201,
        { importId: "i", topRecordId: TOP, created: 3 },
      ],
    });
    const { container } = renderAt(`/sites/${SITE_1}/import-ead`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Import a finding aid" }),
    ).toBeTruthy();
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("checkbox", { name: /Fill missing required/ }));
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/3 archival units from an EAD 2002 file/)).toBeTruthy();
    expect(screen.getByText(/marks 1 unit as staff-only/)).toBeTruthy();
    expect(screen.getByText("Example family (2 units)")).toBeTruthy();
    expect(screen.getByText("/units/top: collection → fonds")).toBeTruthy();
    // File text is text.
    expect(container.querySelector("img")).toBeNull();
    const plan = sent.find((s) => s.path.startsWith("/api/ead-imports/plan"));
    expect(plan?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(plan?.headers["x-oculus-file-name"]).toBe("guide.xml");
    expect(plan?.headers["content-type"]).toBe("application/octet-stream");
    await userEvent.click(screen.getByRole("button", { name: "Import 3 units as drafts" }));
    expect(await screen.findByText(/Imported 3 units as drafts/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the top unit" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${TOP}`,
    );
  });

  it("won't import a blocked plan, and needs 'as a new copy' for a file imported before", async () => {
    const blocked: DryRun = {
      ...REPORT,
      report: { ...REPORT.report, blocked: true },
      units: [
        {
          path: [0],
          level: "file",
          title: "Letters",
          staffOnly: false,
          filled: [],
          missing: ["extent"],
        },
      ],
    };
    server({ "POST /api/ead-imports/plan?template=t-unit": [200, blocked] });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("Letters (file): extent")).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Import 3 units as drafts" }).disabled,
    ).toBe(true);
    cleanup();

    const sent = server({
      "POST /api/ead-imports/plan?template=t-unit": [
        200,
        { ...REPORT, earlier: [{ id: "e", createdAt: "2026-11-29T10:00:00.000Z" }] },
      ],
      "POST /api/ead-imports?template=t-unit&asCopy=1": [
        201,
        { importId: "i2", topRecordId: TOP, created: 3 },
      ],
    });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/This file was imported before/)).toBeTruthy();
    const go = screen.getByRole<HTMLButtonElement>("button", { name: "Import 3 units as drafts" });
    expect(go.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Import it again as a new copy" }));
    expect(go.disabled).toBe(false);
    await userEvent.click(go);
    expect(await screen.findByText(/Imported 3 units as drafts/)).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/ead-imports?template=t-unit&asCopy=1")).toBe(true);
  });

  it("says why a file can't be checked", async () => {
    server({ "POST /api/ead-imports/plan?template=t-unit": [413, { error: "payload_too_large" }] });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/too large to import/)).toBeTruthy();
  });

  // From T-059c4's Stage 2 review (W15, 2026-11-30).
  it("shows the first of a long list and all of it when asked, and says what staff-only means", async () => {
    const warnings = Array.from({ length: 120 }, (_, n) => ({
      path: `/units/${String(n)}`,
      code: "value_refused",
      message: `Value ${String(n)} isn't imported.`,
    }));
    server({
      "POST /api/ead-imports/plan?template=t-unit": [
        200,
        { ...REPORT, report: { ...REPORT.report, warnings, omitted: 7 } },
      ],
      "POST /api/ead-imports?template=t-unit": [
        201,
        { importId: "i", topRecordId: TOP, created: 3, staffOnly: 2 },
      ],
    });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByRole("heading", { level: 3, name: "Warnings (127)" })).toBeTruthy();
    // The check's end is told where a screen reader hears it.
    expect(screen.getByRole("status").textContent).toBe("Checked. The report is below.");
    expect(screen.getByText("/units/49: Value 49 isn't imported.")).toBeTruthy();
    expect(screen.queryByText("/units/119: Value 119 isn't imported.")).toBeNull();
    expect(screen.getByText(/7 more the server counted but didn't list/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show all 120: Warnings" }));
    expect(screen.getByText("/units/119: Value 119 isn't imported.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show all 120/ })).toBeNull();
    expect(
      screen.getByText(/titles, identifiers, names and links are\s+imported like any other/),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Import 3 units as drafts" }));
    expect(
      await screen.findByText(/marks 2 of them staff-only: read each before publishing it/),
    ).toBeTruthy();
  });

  it("says to wait when another finding aid is still being checked", async () => {
    server({
      "POST /api/ead-imports/plan?template=t-unit": [429, { error: "too_many_imports" }],
    });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/Another finding aid is still being checked/)).toBeTruthy();
  });
});

// S-121 (D-197): a file of more units than one request imports.
describe("Import a finding aid in the background", () => {
  const JOB = {
    jobId: "job-1",
    siteId: SITE_1,
    fileName: "guide.xml",
    state: "running",
    stage: "making",
    made: 1200,
    total: 6001,
    stopping: false,
    result: null,
    issues: null,
  };
  const BIG: DryRun = {
    ...REPORT,
    report: { ...REPORT.report, unitCount: 6001 },
    needsJob: true,
    lockSeconds: 73,
  };
  /** The server's list of this person's imports, changed by a test as it goes. */
  function jobServer(jobs: () => unknown[], routes: Record<string, Reply> = {}) {
    return server({
      "GET /api/ead-imports/jobs": () => [200, { jobs: jobs() }],
      "POST /api/ead-imports/plan?template=t-unit": [200, BIG],
      ...routes,
    });
  }

  it("sends a large file as a job, shows it going, and links what it made", async () => {
    let jobs: unknown[] = [];
    const sent = jobServer(() => jobs, {
      "POST /api/ead-imports/jobs?template=t-unit": [202, { jobId: "job-1" }],
    });
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    expect(screen.queryByRole("heading", { name: "Import in the background" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/Until it ends \(about a minute\), nobody else/)).toBeTruthy();
    jobs = [JOB];
    await userEvent.click(
      screen.getByRole("button", { name: "Import 6,001 units in the background" }),
    );
    expect(await screen.findByText("1,200 of 6,001 units made")).toBeTruthy();
    expect(screen.getByText("File: guide.xml")).toBeTruthy();
    // Not as one request.
    expect(sent.some((s) => s.path.startsWith("/api/ead-imports?"))).toBe(false);
    // Asked for by the page, not the person: no use of the session.
    const asked = sent.filter((s) => s.path === "/api/ead-imports/jobs");
    expect(asked.every((s) => s.headers["x-oculus-background"] === "1")).toBe(true);
    // It ends: the next time the page asks, it says so.
    jobs = [
      {
        ...JOB,
        state: "done",
        stage: "finished",
        made: 6001,
        result: { importId: "i", topRecordId: TOP, created: 6001, staffOnly: 2 },
      },
    ];
    expect(
      await screen.findByText(/Imported 6,001 units as drafts/, undefined, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText(/marks 2 of them staff-only/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the top unit" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${TOP}`,
    );
  });

  it("finds a running import when opened again, and stops it", async () => {
    let jobs: unknown[] = [JOB];
    const sent = jobServer(() => jobs, {
      "POST /api/ead-imports/jobs/job-1/cancel": [200, { ...JOB, stopping: true }],
    });
    renderAt(`/sites/${SITE_1}/import-ead`);
    expect(await screen.findByText("1,200 of 6,001 units made")).toBeTruthy();
    jobs = [{ ...JOB, stopping: true }];
    await userEvent.click(screen.getByRole("button", { name: "Stop the import" }));
    expect(await screen.findByText("Stopping. Nothing it made is kept.")).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/ead-imports/jobs/job-1/cancel")).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Stop the import" }).disabled,
    ).toBe(true);
    // Another can't be started meanwhile.
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/already running for your organization/)).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Import 6,001 units in the background",
      }).disabled,
    ).toBe(true);
    jobs = [
      {
        ...JOB,
        state: "cancelled",
        stage: "finished",
        issues: [{ code: "cancelled", message: "The import was stopped, and nothing was made." }],
      },
    ];
    expect(
      await screen.findByText("The import was stopped, and nothing was made.", undefined, {
        timeout: 4000,
      }),
    ).toBeTruthy();
  });

  it("says why an import made nothing, and when the server lost it", async () => {
    const failed = (issue: { code: string; message: string }) => ({
      ...JOB,
      state: "failed",
      stage: "finished",
      issues: [issue],
    });
    jobServer(() => [
      failed({ code: "already_imported", message: "This file was imported <b>before</b>." }),
    ]);
    const { container } = renderAt(`/sites/${SITE_1}/import-ead`);
    expect(
      await screen.findByText("Nothing was imported. This file was imported <b>before</b>."),
    ).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    cleanup();

    jobServer(() => [failed({ code: "no_session", message: "Sign in again." })]);
    renderAt(`/sites/${SITE_1}/import-ead`);
    expect(await screen.findByText(/You were signed out while it ran/)).toBeTruthy();
    cleanup();

    let jobs: unknown[] = [JOB];
    jobServer(() => jobs);
    renderAt(`/sites/${SITE_1}/import-ead`);
    expect(await screen.findByText("1,200 of 6,001 units made")).toBeTruthy();
    jobs = [];
    expect(
      await screen.findByText(/no longer running: the server restarted/, undefined, {
        timeout: 4000,
      }),
    ).toBeTruthy();
  });

  it("says when another person's import is running, or the server is busy", async () => {
    for (const [status, error, words] of [
      [409, "import_running", /already running for your organization/],
      [429, "busy", /as many imports as it can/],
    ] as const) {
      jobServer(() => [], {
        "POST /api/ead-imports/jobs?template=t-unit": [status, { error }],
      });
      renderAt(`/sites/${SITE_1}/import-ead`);
      await chooseFileAndTemplate();
      await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
      await userEvent.click(
        await screen.findByRole("button", { name: "Import 6,001 units in the background" }),
      );
      expect(await screen.findByText(words)).toBeTruthy();
      cleanup();
    }
  });

  it("keeps the template and the choices still while the file is checked (S-1834)", async () => {
    server({ "POST /api/ead-imports/plan?template=t-unit": [200, REPORT] });
    const release = holdAnswers("/api/ead-imports/plan");
    renderAt(`/sites/${SITE_1}/import-ead`);
    await chooseFileAndTemplate();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    const still = () => [
      screen.getByRole<HTMLButtonElement>("button", { name: /Template for the units/ }).disabled,
      screen.getByRole<HTMLButtonElement>("button", { name: /Identifier type/i }).disabled,
      screen.getByRole<HTMLInputElement>("checkbox", { name: /Fill missing required/ }).disabled,
    ];
    expect(still()).toEqual([true, true, true]);
    release();
    expect(await screen.findByText(/3 archival units from an EAD 2002 file/)).toBeTruthy();
    expect(still()).toEqual([false, false, false]);
  });
});
