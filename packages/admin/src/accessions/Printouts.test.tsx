// @vitest-environment jsdom
// The accession register and the thank-you letter in the admin (T-073c3a,
// D-165): the register gathers every page, oldest first, narrows to a range
// of days, prints and downloads; the letter starts from the accession and
// the donor's saved address, can be changed, prints, and starts again; a
// person without Donor relations is told so; links reach both screens.
// Every person, donor and accession here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { REGISTER_MAX_PAGES } from "./Printouts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const ACC_1 = "a1111111-1111-4111-8111-111111111111";
const ACC_2 = "a2222222-2222-4222-8222-222222222222";
const DONOR = "d1111111-1111-4111-8111-111111111111";

function accession(id: string, number: string, change: Record<string, unknown> = {}) {
  return {
    id,
    organizationId: ORG_A,
    number: { type: "accession_number", value: number },
    sourceAgent: { recordId: DONOR, label: "Invented Family" },
    receivedOn: "2026-10-01",
    method: "gift",
    materials: "Invented letters and photographs",
    deedStatus: "signed",
    deedSignedOn: "2026-10-03",
    records: [],
    ...change,
  };
}

function view(acc: ReturnType<typeof accession>) {
  return {
    accession: acc,
    version: 3,
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-02T12:00:00.000Z",
  };
}

function server(routes: Record<string, Reply>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/donors": [200, { donors: [], complete: true }],
    ...routes,
  });
}

const NEWER = view(accession(ACC_1, "2026.014"));
const OLDER = view(
  accession(ACC_2, "2025.040", {
    sourceAgent: { recordId: DONOR, label: "Invented Estate" },
    receivedOn: "2025-04-02",
    method: "bequest",
    deedStatus: "missing",
    deedSignedOn: undefined,
  }),
);

describe("the accession register", () => {
  it("gathers every page, oldest first, and narrows to a range of days", async () => {
    server({
      "GET /api/accessions": [200, { accessions: [NEWER], next: ACC_1 }],
      [`GET /api/accessions?before=${ACC_1}`]: [200, { accessions: [OLDER], next: null }],
    });
    renderAt("/accessions/register");
    const table = await screen.findByRole("table", { name: "Accessions in the order received" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("rowheader")[0]?.textContent)).toEqual([
      "2025.040",
      "2026.014",
    ]);
    expect(rows[0]?.textContent).toContain("Invented Estate");
    expect(rows[0]?.textContent).toContain("Bequest");
    expect(rows[0]?.textContent).toContain("Deed missing");
    expect(rows[1]?.textContent).toContain("Signed 2026-10-03");
    expect(
      screen.getByRole("heading", { name: "Invented Archive: accession register" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/All accessions · 2 accessions · Printed .* by Ada Invented/),
    ).toBeTruthy();
    expect(screen.getByText(/Staff only: this register names donors/)).toBeTruthy();

    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Received from" }), "2026-01-01");
    await waitFor(() => {
      expect(within(table).getAllByRole("row")).toHaveLength(2);
    });
    expect(screen.getByText(/Received from 2026-01-01 · 1 accession ·/)).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Received to" }), "2026-06-30");
    expect(await screen.findByText("No accessions received in these days.")).toBeTruthy();
    const csv = screen.getByRole("button", { name: "Download as CSV" });
    expect(csv.hasAttribute("disabled") || csv.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("doesn't say it is narrowed by an end that narrows nothing (S-1799)", async () => {
    server({ "GET /api/accessions": [200, { accessions: [NEWER, OLDER], next: null }] });
    renderAt("/accessions/register");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Received from" }), "2026");
    expect(screen.getByText(/All accessions · 2 accessions ·/)).toBeTruthy();
    expect(screen.queryByText(/Received from 2026 /)).toBeNull();
  });

  it("prints with the browser and downloads the rows shown as CSV", async () => {
    server({ "GET /api/accessions": [200, { accessions: [NEWER, OLDER], next: null }] });
    const printed = vi.fn();
    vi.stubGlobal("print", printed);
    const made: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      made.push(blob);
      return "blob:invented";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clicked: { download: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ download: this.download, href: this.href });
    });
    renderAt("/accessions/register");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Print the register" }));
    expect(printed).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toMatch(/^invented-archive-register-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(clicked[0]?.href).toBe("blob:invented");
    const bytes = new Uint8Array((await made[0]?.arrayBuffer()) ?? new ArrayBuffer(0));
    // The byte order mark, so spreadsheet programs read it as UTF-8.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await made[0]?.text();
    expect(text?.split("\r\n").slice(0, 3)).toEqual([
      "Accession,Received,Donor or source,Method,Materials,Deed of gift,Records,Deaccessioned",
      "2025.040,2025-04-02,Invented Estate,Bequest,Invented letters and photographs,Deed missing,0,",
      "2026.014,2026-10-01,Invented Family,Gift,Invented letters and photographs,Signed 2026-10-03,0,",
    ]);
    await waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:invented");
    });
  });

  it("says when the register stopped before the last page", async () => {
    // Every page points at another: the register stops at its limit.
    let n = 0;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/accessions": [200, { accessions: [NEWER], next: "c0" }],
    });
    const original = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string, init?: RequestInit) => {
        if (input.startsWith("/api/accessions?before=")) {
          n += 1;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                accessions: [view(accession(`p${String(n)}`, `2020.${String(n)}`))],
                next: `c${String(n)}`,
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
          );
        }
        return original(input, init);
      }),
    );
    renderAt("/accessions/register");
    expect(
      await screen.findByText(
        `This register stops at the first ${String(REGISTER_MAX_PAGES)} accessions Oculus could gather at once; the oldest may be missing.`,
      ),
    ).toBeTruthy();
    expect(n).toBe(REGISTER_MAX_PAGES - 1);
  });

  it("tells someone without Donor relations why it's empty", async () => {
    server({ "GET /api/accessions": [403, { error: "forbidden" }] });
    renderAt("/accessions/register");
    expect(
      await screen.findByText(
        "Only people with the Donor relations role can see accessions and donors.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("is linked from the Accessions list", async () => {
    server({ "GET /api/accessions": [200, { accessions: [NEWER], next: null }] });
    renderAt("/accessions");
    const link = await screen.findByRole("link", { name: "Print accession register" });
    expect(link.getAttribute("href")).toBe("/accessions/register");
  });
});

describe("the thank-you letter", () => {
  const contact: Reply = [
    200,
    {
      contact: {
        agentId: DONOR,
        address: "1 Invented Lane\nInvented Town",
        email: "x@example.org",
      },
      version: 2,
      updatedAt: "2026-10-01T00:00:00.000Z",
    },
  ];

  it("starts from the accession and the donor's address, changes and prints", async () => {
    server({
      [`GET /api/accessions/${ACC_1}`]: [200, NEWER],
      [`GET /api/donors/${DONOR}/contact`]: contact,
    });
    const printed = vi.fn();
    vi.stubGlobal("print", printed);
    renderAt(`/accessions/${ACC_1}/thank-you`);
    const sheet = await screen.findByRole("region", { name: "The letter as it prints" });
    expect(within(sheet).getByText("Invented Archive")).toBeTruthy();
    expect(
      within(sheet).getByText(/^Invented Family\s+1 Invented Lane\s+Invented Town$/),
    ).toBeTruthy();
    expect(within(sheet).getByText("Dear Invented Family,")).toBeTruthy();
    expect(
      within(sheet).getByText(
        /thank you for your generous gift of Invented letters and photographs/,
      ),
    ).toBeTruthy();
    expect(within(sheet).getByText(/accession 2026\.014/)).toBeTruthy();
    expect(within(sheet).getByText("Ada Invented")).toBeTruthy();
    // The email and anything else saved for the donor stays off the letter.
    expect(sheet.textContent).not.toContain("x@example.org");

    const user = userEvent.setup();
    const greeting = screen.getByRole("textbox", { name: "Greeting" });
    await user.clear(greeting);
    await user.type(greeting, "Dear Jo,");
    await user.type(screen.getByRole("textbox", { name: "Their title" }), "Invented curator");
    expect(within(sheet).getByText("Dear Jo,")).toBeTruthy();
    expect(within(sheet).getByText(/^Ada Invented\s+Invented curator$/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Print the letter" }));
    expect(printed).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Start again" }));
    expect(within(sheet).getByText("Dear Invented Family,")).toBeTruthy();
  });

  it("starts without an address when none is saved or it isn't shown", async () => {
    server({
      [`GET /api/accessions/${ACC_1}`]: [200, NEWER],
      [`GET /api/donors/${DONOR}/contact`]: [404, { error: "not_found" }],
    });
    renderAt(`/accessions/${ACC_1}/thank-you`);
    const field = await screen.findByRole("textbox", { name: "Name and address" });
    expect((field as HTMLTextAreaElement).value).toBe("Invented Family");
    cleanup();

    server({
      [`GET /api/accessions/${ACC_1}`]: [200, NEWER],
      [`GET /api/donors/${DONOR}/contact`]: [403, { error: "forbidden" }],
    });
    renderAt(`/accessions/${ACC_1}/thank-you`);
    expect(
      await screen.findByText(
        "The donor's saved address isn't shown to you, so the letter starts without it. Type it in below.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Name and address" }).value,
    ).toBe("Invented Family");
  });

  it("refuses people without Donor relations and says when there's no such accession", async () => {
    server({ [`GET /api/accessions/${ACC_1}`]: [403, { error: "forbidden" }] });
    renderAt(`/accessions/${ACC_1}/thank-you`);
    expect(
      await screen.findByText(
        "Only people with the Donor relations role can see accessions and donors.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("region", { name: "The letter as it prints" })).toBeNull();
    cleanup();

    server({ [`GET /api/accessions/${ACC_1}`]: [404, { error: "not_found" }] });
    renderAt(`/accessions/${ACC_1}/thank-you`);
    expect(await screen.findByRole("heading", { name: "No such accession" })).toBeTruthy();
  });

  it("is linked from the accession and from the donor's page", async () => {
    server({
      [`GET /api/accessions/${ACC_1}`]: [200, NEWER],
      "GET /api/accessions*": [200, { accessions: [NEWER], next: null }],
      [`GET /api/donors/${DONOR}/contact`]: contact,
    });
    renderAt(`/accessions/${ACC_1}`);
    const link = await screen.findByRole("link", { name: "Thank-you letter" });
    expect(link.getAttribute("href")).toBe(`/accessions/${ACC_1}/thank-you`);
    cleanup();

    renderAt(`/donors/${DONOR}`);
    const fromDonor = await screen.findByRole("link", { name: "Thank-you letter for 2026.014" });
    expect(fromDonor.getAttribute("href")).toBe(`/accessions/${ACC_1}/thank-you`);
  });
});
