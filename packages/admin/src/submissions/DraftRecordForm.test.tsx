// @vitest-environment jsdom
// "Make a draft record" on a submission's card (T-165b, D-505): the kind,
// template and which answer goes where, sent as the service takes them; the
// sender's details offered only for staff-only fields; the records made
// from it linked. Every name is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { DraftRecordForm } from "./DraftRecordForm";

const SUBMISSION = "00000000-0000-4000-8000-0000000000f1";
const BASE = `/api/sites/${SITE_1}/submissions/${SUBMISSION}`;
const MADE = "00000000-0000-4000-8000-0000000000f2";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (key: string, kind: string, visibility: "public" | "staff") => ({
  key,
  label: key === "note" ? "Note" : key === "donor" ? "Donor" : "Size",
  kind,
  visibility,
  required: false,
  repeatable: false,
  inherited: false,
});

const templates = {
  templates: [
    {
      key: "t-gift",
      version: 1,
      template: {
        key: "t-gift",
        label: "Invented gift",
        appliesTo: ["object"],
        fields: [
          field("note", "long_text", "public"),
          field("donor", "text", "staff"),
          field("size", "number", "public"),
        ],
      },
    },
  ],
};

describe("DraftRecordForm", () => {
  it("makes a draft record with answers in the fields chosen", async () => {
    let records: unknown[] = [];
    const sent = fakeServer({
      [`GET ${BASE}/records`]: () => [200, { records }],
      "GET /api/templates": [200, templates],
      [`POST ${BASE}/draft-record`]: () => {
        records = [{ recordId: MADE, madeAt: "2026-12-14T15:00:00.000Z" }];
        return [201, { recordId: MADE, version: 1 }];
      },
    });
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <DraftRecordForm
            siteId={SITE_1}
            submissionId={SUBMISSION}
            answers={{ name: "Invented Donor", items: "A quilt" }}
            labelOf={(k) => (k === "name" ? "Name" : "What they would like to offer")}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Make a draft record" }));
    await userEvent.selectOptions(
      await screen.findByRole("combobox", { name: "Template" }),
      "t-gift",
    );
    // A public field isn't offered the sender's name; a staff-only one is; a number field none.
    const note = screen.getByRole("combobox", { name: /^Note/ });
    expect(screen.queryByRole("combobox", { name: /^Size/ })).toBeNull();
    expect([...(note as HTMLSelectElement).options].map((o) => o.value)).toEqual(["", "items"]);
    await userEvent.selectOptions(note, "items");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /^Donor/ }), "name");
    await userEvent.click(screen.getByRole("button", { name: "Make the draft record" }));
    expect(await screen.findByText(/Draft record made/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      kind: "object",
      templateKey: "t-gift",
      fields: { note: "items", donor: "name" },
    });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "draft 1" }).getAttribute("href")).toBe(
        `/sites/${SITE_1}/records/${MADE}`,
      );
    });
  });
});
