// @vitest-environment jsdom
// Deaccessions (T-146b, D-339): the list, a proposal approved by the
// person signed in (sent whole with If-Match), a board decision with its
// date and minute, the body for each step, and names shown as text.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { deaccessionBody } from "./DeaccessionScreen";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const D = "12121212-1212-4212-8212-121212121212";
const LANTERN = "11111111-1111-4111-8111-111111111111";
const PROPOSER = "22222222-2222-4222-8222-222222222222";
const ME = "00000000-0000-4000-8000-0000000000ff";

const VIEW = {
  deaccession: {
    id: D,
    organizationId: "33333333-3333-4333-8333-333333333333",
    number: "D-1 <img src=x onerror=alert(1)>",
    status: "proposed",
    recordIds: [LANTERN],
    reason: "duplicate",
    reasonNote: "A second lantern.",
    proposedBy: PROPOSER,
    proposedOn: "2026-12-01",
    donorNotice: "not_needed",
  },
  version: 1,
  updatedAt: "2026-12-07T10:00:00.000Z",
  checks: [
    {
      recordId: LANTERN,
      onAgreedLoan: false,
      inOpenExhibition: false,
      deedRestricted: false,
      published: false,
    },
  ],
  titles: { [LANTERN]: "Invented lantern" },
};

function server(routes: Record<string, Reply | (() => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/deaccessions": [200, { deaccessions: [VIEW] }],
    ...routes,
  });
}

describe("Deaccessions", () => {
  it("lists them with status and reason, names as text", async () => {
    server();
    const { container } = renderAt("/deaccessions");
    const link = await screen.findByRole("link", { name: VIEW.deaccession.number });
    expect(link.getAttribute("href")).toBe(`/deaccessions/${D}`);
    const row = link.closest("tr") as HTMLElement;
    expect(within(row).getByText("Proposed")).toBeTruthy();
    expect(within(row).getByText("A duplicate")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    // The year's report downloads (T-146c).
    const csv = screen.getByRole("link", { name: /as a spreadsheet/ });
    expect(csv.getAttribute("href")).toMatch(
      /^\/api\/deaccessions\/report\?year=\d{4}&format=csv$/,
    );
  });

  it("approves as the person signed in, sending the whole deaccession with If-Match", async () => {
    const sent = server({
      [`GET /api/deaccessions/${D}`]: [200, VIEW],
      [`PUT /api/deaccessions/${D}`]: [
        200,
        { ...VIEW, version: 2, deaccession: { ...VIEW.deaccession, status: "approved" } },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/deaccessions/${D}`);
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v1"');
    const body = (put?.body as { deaccession: Record<string, unknown> }).deaccession;
    expect(body.status).toBe("approved");
    expect(body.recordIds).toEqual([LANTERN]);
    expect((body.approval as Record<string, unknown>).by).toBe(ME);
    expect((body.approval as Record<string, unknown>).kind).toBe("person");
    expect(body).not.toHaveProperty("proposedBy");
    expect(body).not.toHaveProperty("id");
  });

  it("fills the form from a newer version read later, but never saves over it (S-1796)", async () => {
    let version = 1;
    const sent = server({
      [`GET /api/deaccessions/${D}`]: () => [
        200,
        {
          ...VIEW,
          version,
          deaccession: { ...VIEW.deaccession, notes: `Notes of version ${String(version)}` },
        },
      ],
      [`PUT /api/deaccessions/${D}`]: [412, { error: "version_conflict" }],
    });
    const user = userEvent.setup();
    const { queries } = renderAt(`/deaccessions/${D}`);
    const notes = () => screen.getByLabelText<HTMLTextAreaElement>("Notes");
    expect(await screen.findByDisplayValue("Notes of version 1")).toBeTruthy();
    // Nothing changed here: what someone else saved meanwhile is shown.
    version = 2;
    await queries.invalidateQueries({ queryKey: ["deaccession"] });
    expect(await screen.findByDisplayValue("Notes of version 2")).toBeTruthy();
    // Changed here: kept, and saved only over the version it was typed on.
    await user.type(notes(), " and mine");
    version = 3;
    await queries.invalidateQueries({ queryKey: ["deaccession"] });
    expect(notes().value).toBe("Notes of version 2 and mine");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone else saved this deaccession/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.headers["if-match"]).toBe('"v2"');
  });

  it("lists the parts and scans it doesn't name, and counts the ones out of sight (S-312)", async () => {
    const PART = "0193a5b0-0000-7000-8000-0000000000f1";
    server({
      [`GET /api/deaccessions/${D}`]: [
        200,
        {
          ...VIEW,
          parts: [
            {
              recordId: PART,
              underId: LANTERN,
              via: "part",
              workflowState: "published",
              open: true,
              title: "<b>Invented letters</b>",
            },
          ],
          partsNotShown: 2,
          partsOpen: true,
        },
      ],
    });
    renderAt(`/deaccessions/${D}`);
    const heading = await screen.findByRole("heading", { name: "Parts and scans" });
    const section = heading.closest("section");
    if (section === null) throw new Error("no section");
    expect(within(section).getByText(/<b>Invented letters<\/b>/)).toBeTruthy();
    expect(within(section).getByText(/a part of Invented lantern, published/)).toBeTruthy();
    expect(within(section).getByText(/And 2 more/)).toBeTruthy();
    expect(within(section).getByText(/published or waiting for review\./)).toBeTruthy();
    expect(section.querySelector("b")).toBeNull();
  });
});

describe("deaccessionBody", () => {
  const text = {
    number: "D-1",
    reason: "duplicate",
    reasonNote: "",
    proposedOn: "2026-12-01",
    donorNotice: "not_needed",
    notifiedOn: "",
    notes: "",
    approvalKind: "board",
    decidedOn: "2026-11-30",
    minute: "Item 4",
    approvalNote: "",
    restrictionsReviewed: "no",
    rejectionNote: "",
    method: "transfer",
    recipient: " Invented County Museum ",
    proceeds: "",
    currency: "",
    proceedsFund: "",
    disposedOn: "2026-12-07",
    disposalNote: "",
  };
  it("records a board decision with its date and minute, and leaves empty boxes out", () => {
    const body = deaccessionBody(text, [LANTERN], VIEW.deaccession, "approve", ME);
    expect(body.approval).toEqual({
      kind: "board",
      by: ME,
      decidedOn: "2026-11-30",
      minute: "Item 4",
    });
    expect(body).not.toHaveProperty("reasonNote");
    expect(body.disposal).toEqual({
      method: "transfer",
      recipient: "Invented County Museum",
      disposedOn: "2026-12-07",
    });
  });
  it("keeps the stored approval on later steps", () => {
    const approved = {
      ...VIEW.deaccession,
      status: "approved",
      approval: { kind: "person", by: ME, approvedOn: "2026-12-07" },
    };
    const body = deaccessionBody(text, [LANTERN], approved, "complete", PROPOSER);
    expect(body.status).toBe("completed");
    expect(body.approval).toEqual(approved.approval);
    expect(body.completedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});
