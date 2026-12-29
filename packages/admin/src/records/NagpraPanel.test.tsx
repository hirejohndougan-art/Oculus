// @vitest-environment jsdom
// A record's NAGPRA panel (T-171b3): handling instructions alone for
// someone without nagpra.view; nothing when there are none; the mark and
// its consents for a holder, who marks the record and records a consent.
// Every name is invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { NagpraPanel } from "./NagpraPanel";

const RECORD = "00000000-0000-4000-8000-0000000000c7";
const BASE = `/api/records/${RECORD}/nagpra`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <NagpraPanel siteId={SITE_1} recordId={RECORD} />
    </QueryClientProvider>,
  );
}

const MARK = {
  category: "sacred_object",
  note: "Invented note.",
  handling: "Gloves; keep covered.",
  setAt: "2026-12-16T09:00:00.000Z",
};
const consents = (list: unknown[]) => ({
  recordId: RECORD,
  marked: true,
  today: "2026-12-16",
  consents: list,
  canChange: true,
});

describe("NagpraPanel (T-171b3)", () => {
  it("shows only the handling instructions to someone without nagpra.view, and nothing when there are none", async () => {
    fakeServer({
      [`GET ${BASE}/handling`]: [
        200,
        { recordId: RECORD, handling: "Gloves; keep covered.", canView: false },
      ],
    });
    show();
    expect(await screen.findByText("Gloves; keep covered.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Handling instructions" })).toBeTruthy();
    expect(screen.queryByText(/Sacred object/u)).toBeNull();
    cleanup();
    fakeServer({
      [`GET ${BASE}/handling`]: [200, { recordId: RECORD, handling: null, canView: false }],
    });
    const { container } = show();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container.textContent).toBe("");
  });

  it("marks a record and records a consent for a NAGPRA editor", async () => {
    let marked: unknown = null;
    let list: unknown[] = [];
    const sent = fakeServer({
      [`GET ${BASE}/handling`]: [200, { recordId: RECORD, handling: null, canView: true }],
      [`GET ${BASE}`]: () => [200, { recordId: RECORD, mark: marked, canChange: true }],
      [`PUT ${BASE}`]: (s) => {
        marked = { ...MARK, ...(s.body as { mark: object }).mark };
        return [200, { recordId: RECORD, mark: marked, canChange: true }];
      },
      [`GET ${BASE}/consents`]: () => [200, consents(list)],
      [`POST ${BASE}/consents`]: () => {
        list = [
          {
            id: "00000000-0000-4000-8000-0000000000d1",
            parties: ["Invented Nation"],
            givenOn: "2026-12-01",
            uses: ["exhibition"],
            conditions: "",
            endsOn: null,
            withdrawnAt: null,
            withdrawnReason: null,
            inForce: ["exhibition"],
          },
        ];
        return [201, consents(list)];
      },
    });
    const user = userEvent.setup();
    show();
    expect(
      await screen.findByText("This record isn't marked possibly NAGPRA-related."),
    ).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), "sacred_object");
    await user.type(screen.getByRole("textbox", { name: "Handling instructions:" }), "Gloves.");
    await user.click(screen.getByRole("button", { name: "Mark possibly NAGPRA-related" }));
    expect(await screen.findByText("Marked possibly NAGPRA-related: Sacred object.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      mark: { category: "sacred_object", note: "", handling: "Gloves." },
    });
    expect(
      await screen.findByText("No consent is recorded, so nothing is allowed yet."),
    ).toBeTruthy();
    await user.type(
      screen.getByRole("textbox", { name: "Consulting parties who gave it (one a line)" }),
      "Invented Nation",
    );
    await user.type(screen.getByLabelText("Day it was given"), "2026-12-01");
    await user.click(screen.getByRole("checkbox", { name: "exhibition" }));
    await user.click(screen.getByRole("button", { name: "Record the consent" }));
    expect(await screen.findByText("In force today for exhibition.")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      consent: {
        parties: ["Invented Nation"],
        givenOn: "2026-12-01",
        uses: ["exhibition"],
        conditions: "",
        endsOn: null,
      },
    });
  });

  it("shows a scan's instructions to a holder of nagpra.view too, from the record it shows (S-1770)", async () => {
    for (const [mark, canChange] of [
      [null, false],
      [null, true],
      [{ ...MARK, handling: "" }, true],
    ] as const) {
      fakeServer({
        [`GET ${BASE}/handling`]: [
          200,
          { recordId: RECORD, handling: "Gloves; keep covered.", canView: true },
        ],
        [`GET ${BASE}`]: [200, { recordId: RECORD, mark, canChange }],
        [`GET ${BASE}/consents`]: [200, consents([])],
      });
      show();
      expect(await screen.findByText("Gloves; keep covered.")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Handling instructions" })).toBeTruthy();
      cleanup();
    }
  });

  it("says what the server refused, in its words (S-1771)", async () => {
    const message = "Record a consent once it is given: the day it was given hasn't come yet.";
    fakeServer({
      [`GET ${BASE}/handling`]: [200, { recordId: RECORD, handling: null, canView: true }],
      [`GET ${BASE}`]: [200, { recordId: RECORD, mark: MARK, canChange: true }],
      [`GET ${BASE}/consents`]: [200, consents([])],
      [`POST ${BASE}/consents`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["consent", "givenOn"], code: "given_later", message }],
        },
      ],
    });
    const user = userEvent.setup();
    show();
    await user.type(
      await screen.findByRole("textbox", { name: "Consulting parties who gave it (one a line)" }),
      "Invented Nation",
    );
    await user.type(screen.getByLabelText("Day it was given"), "2026-12-17");
    await user.click(screen.getByRole("checkbox", { name: "exhibition" }));
    await user.click(screen.getByRole("button", { name: "Record the consent" }));
    expect(await screen.findByText(message)).toBeTruthy();
  });
});
