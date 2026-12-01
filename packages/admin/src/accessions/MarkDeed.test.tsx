// @vitest-environment jsdom
// S-076 (D-198): marking a deed sent or signed from the Deeds list, moved
// over from the older Intake screens: the whole accession again from the
// version listed with only the status changed, no id or organization in the
// body, the offer to withdraw what a mark holds back, a stale version said
// in words. Every person and record here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import type { AccessionView } from "./model";
import { markedInput } from "./MarkDeed";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const ACC = "a1111111-1111-4111-8111-111111111111";
const DONOR = "d1111111-1111-4111-8111-111111111111";
const REC = "e1111111-1111-4111-8111-111111111111";

function accession(change: Record<string, unknown> = {}) {
  return {
    id: ACC,
    organizationId: ORG_A,
    number: { type: "accession_number", value: "2026.014" },
    sourceAgent: { recordId: DONOR, label: "Invented Family" },
    receivedOn: "2026-10-01",
    method: "gift",
    materials: "Invented letters",
    deedStatus: "missing",
    records: [{ recordId: REC, label: "Invented lantern" }],
    ...change,
  };
}

function view(change: Record<string, unknown> = {}, version = 1) {
  return {
    accession: accession(change),
    version,
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-02T12:00:00.000Z",
  };
}

function server(put?: Reply) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/accessions": [200, { accessions: [view()], next: null }],
    "GET /api/donors": [200, { donors: [], complete: true }],
    ...(put === undefined ? {} : { [`PUT /api/accessions/${ACC}`]: put }),
  });
}

describe("markedInput", () => {
  it("changes only the deed's status and drops a signing day from a deed that isn't signed", () => {
    const signed = view({ deedStatus: "signed", deedSignedOn: "2026-10-05" }) as AccessionView;
    expect(markedInput(signed, "signed")).toHaveProperty("deedSignedOn", "2026-10-05");
    const input = markedInput(signed, "sent");
    expect(input).toHaveProperty("deedStatus", "sent");
    expect(input).not.toHaveProperty("deedSignedOn");
    expect(input).not.toHaveProperty("id");
    expect(input).not.toHaveProperty("organizationId");
    expect(input).toHaveProperty("materials", "Invented letters");
  });
});

describe("the Deeds list's marks", () => {
  it("marks a missing deed sent from the version listed", async () => {
    const sent = server([200, { ...view({ deedStatus: "sent" }, 2), nowHeld: [] }]);
    renderAt("/deeds");
    expect(screen.queryByRole("button", { name: "Mark 2026.014 as signed" })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Mark 2026.014 as sent" }));
    const put = await waitFor(() => {
      const found = sent.find((s) => s.method === "PUT");
      expect(found).toBeDefined();
      return found;
    });
    expect(put?.headers["if-match"]).toBe('"v1"');
    const body = (put?.body as { accession: Record<string, unknown> }).accession;
    expect(body.deedStatus).toBe("sent");
    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("organizationId");
  });

  it("offers to withdraw the records a mark holds back, and withdraws none by itself", async () => {
    const sent = server([200, { ...view({ deedStatus: "sent" }, 2), nowHeld: [REC] }]);
    renderAt("/deeds");
    await userEvent.click(await screen.findByRole("button", { name: "Mark 2026.014 as sent" }));
    expect(
      await screen.findByRole("heading", { name: "1 published record is held back now" }),
    ).toBeTruthy();
    expect(sent.some((s) => s.path.endsWith("/withdraw"))).toBe(false);
  });

  it("says in words that the accession changed since the list was read", async () => {
    server([412, { error: "version_conflict" }]);
    renderAt("/deeds");
    await userEvent.click(await screen.findByRole("button", { name: "Mark 2026.014 as sent" }));
    expect(await screen.findByText(/Someone else saved this accession/)).toBeTruthy();
  });
});
