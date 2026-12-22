// @vitest-environment jsdom
// Import a spreadsheet (T-116): linked only for people who may make
// objects, checks the file with the template and kind (nothing saved), shows
// refused rows as text, sends the staff's mapping, and saves only after the
// button, leaving out refused rows only when asked.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, openNavGroup, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { A1, TEMPLATES_REPLY } from "../records/records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PLAN = {
  header: ["Name", "note"],
  mapping: { note: "note" },
  suggested: true,
  wouldCreate: 1,
  refused: 1,
  rowCount: 2,
  skippedColumns: [{ column: "Name", reason: "not mapped to a field" }],
  formulaLike: [{ row: 3, column: "note" }],
  truncated: false,
  rows: [
    { row: 2, status: "create", title: "A", problems: [] },
    {
      row: 3,
      status: "refused",
      title: "B",
      problems: ["The title is empty. <img src=x onerror=alert(1)>"],
    },
  ],
};

function server(routes: Record<string, Reply | ((s: never) => Reply)> = {}, kinds = ["object"]) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: kinds, review: false }],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    ...routes,
  });
}

async function chooseFile() {
  const input = await waitFor(() => {
    const found = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (found === null) throw new Error("no file input");
    return found;
  });
  await userEvent.upload(input, new File(["Name,note\nA,x\n"], "sheet.csv", { type: "text/csv" }));
}

describe("Import a spreadsheet", () => {
  it("is linked only for people who may make objects", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    // Under the sidebar's Add and import group (S-561).
    await openNavGroup("Add and import");
    expect(await screen.findByRole("link", { name: "Import a spreadsheet" })).toBeTruthy();
    cleanup();
    server({}, ["archival_unit"]);
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Import a spreadsheet", hidden: true })).toBeNull();
  });

  it("checks the file, shows what is refused as text, and saves only after the button", async () => {
    const sent = server({
      "POST /api/spreadsheet-imports/plan?template=t-object&kind=object": [200, PLAN],
      "POST /api/spreadsheet-imports?template=t-object&kind=object&skipRefused=1&mapping=%7B%22note%22%3A%22note%22%7D":
        [201, { created: 1, skippedRefused: 1, rows: [{ row: 2, recordId: "r" }] }],
    });
    const { container } = renderAt(`/sites/${SITE_1}/import-spreadsheet`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Import a spreadsheet" }),
    ).toBeTruthy();
    await chooseFile();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/2 rows: 1 would be made, 1 refused/)).toBeTruthy();
    expect(screen.getByText(/The title is empty\./)).toBeTruthy();
    expect(screen.getByText(/1 cell looks like a formula/)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    // A column can fill the record's own position on a map (S-493b).
    expect(
      screen.getAllByRole("option", { name: "Position on a map: latitude", hidden: true }).length,
    ).toBeGreaterThan(0);
    const plan = sent.find((s) => s.path.startsWith("/api/spreadsheet-imports/plan"));
    expect(plan?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(sent.some((s) => s.path.startsWith("/api/spreadsheet-imports?"))).toBe(false);
    // A refused row blocks saving until it is left out.
    const save = screen.getByRole("button", { name: "Save as drafts" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /Leave out the refused rows/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save as drafts" }));
    expect(await screen.findByText("1 draft was saved.")).toBeTruthy();
  });

  it("warns about a file saved here before, and saves it again only when asked (T-116 part)", async () => {
    const once = {
      ...PLAN,
      refused: 0,
      rows: [{ row: 2, status: "create", title: "A", problems: [] }],
      alreadySaved: {
        firstSavedAt: "2026-12-20T10:00:00.000Z",
        lastSavedAt: "2026-12-21T10:00:00.000Z",
        times: 1,
        created: 3,
      },
    };
    const sent = server({
      "POST /api/spreadsheet-imports/plan?template=t-object&kind=object": [200, once],
      "POST /api/spreadsheet-imports?template=t-object&kind=object&again=1&mapping=%7B%22note%22%3A%22note%22%7D":
        [201, { created: 1, skippedRefused: 0, rows: [{ row: 2, recordId: "r" }] }],
    });
    renderAt(`/sites/${SITE_1}/import-spreadsheet`);
    await chooseFile();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(
      await screen.findByText(
        /This same file was saved as drafts here before, last on 2026-12-21 \(3 drafts\)/,
      ),
    ).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save as drafts" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Yes, save it again" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as drafts" }));
    expect(await screen.findByText("1 draft was saved.")).toBeTruthy();
    expect(sent.some((s) => s.path.includes("again=1"))).toBe(true);
  });
});
