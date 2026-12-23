// @vitest-environment jsdom
// Printing a record or a set (S-557): what is asked of the server for each,
// the file's name, the limit said for a large set, and a refusal in words.
// Everything is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import PrintRecords, { printFileName } from "./PrintRecords";

const RECORD = "11111111-1111-4111-8111-111111111111";
const SET = "22222222-2222-4222-8222-222222222222";
let saved: string[] = [];

beforeEach(() => {
  saved = [];
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => "blob:invented",
      revokeObjectURL: () => undefined,
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("printing", () => {
  it("asks for a record's sheet, without staff details when unticked", async () => {
    const sent = fakeServer({ "POST /api/record-sheets": [200, {}] });
    render(<PrintRecords target={{ recordId: RECORD }} name={'Lamp: "brass"'} siteId={SITE_1} />);
    await userEvent.click(screen.getByRole("button", { name: "Print this record" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Include staff details/ }));
    await userEvent.click(screen.getByRole("button", { name: "Download the PDF" }));
    await waitFor(() => {
      expect(saved).toEqual(["Lamp brass.pdf"]);
    });
    expect(sent[0]?.body).toEqual({ layout: "sheet", recordIds: [RECORD], staffDetails: false });
    expect(sent[0]?.headers["x-oculus-site"]).toBe(SITE_1);
  });

  it("prints a set as cards, and says when it is too large to print whole", async () => {
    const sent = fakeServer({ "POST /api/record-sheets": [200, {}] });
    render(<PrintRecords target={{ setId: SET, size: 140 }} name="Kitchen" siteId={SITE_1} />);
    await userEvent.click(screen.getByRole("button", { name: "Print this set" }));
    expect(screen.getByText(/first 100/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Layout/ }));
    await userEvent.click(await screen.findByRole("option", { name: /cards/ }));
    await userEvent.click(screen.getByRole("button", { name: "Download the PDF" }));
    await waitFor(() => {
      expect(sent[0]?.body).toEqual({ layout: "card", setId: SET, staffDetails: true });
    });
  });

  it("says why nothing was printed", async () => {
    fakeServer({ "POST /api/record-sheets": [503, { error: "busy" }] });
    render(<PrintRecords target={{ recordId: RECORD }} name="Lamp" siteId={SITE_1} />);
    await userEvent.click(screen.getByRole("button", { name: "Print this record" }));
    await userEvent.click(screen.getByRole("button", { name: "Download the PDF" }));
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
    expect(saved).toEqual([]);
  });

  it("names a file safely", () => {
    expect(printFileName("  ???  ")).toBe("records.pdf");
    expect(printFileName("Tools/1910 & later")).toBe("Tools 1910 later.pdf");
  });
});
