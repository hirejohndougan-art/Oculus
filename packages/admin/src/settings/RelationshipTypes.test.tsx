// @vitest-environment jsdom
// Settings › Relationships (T-155b2, D-318): the types listed with both
// labels and their kinds as text; a new one sent with If-None-Match, a
// change with the version read; the server's problem said in words.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = {
  ...me([
    {
      siteId: SITE_1,
      organizationId: ORG_A,
      siteName: "Invented archive site",
      organizationName: "Invented Archive",
    },
  ]),
  systemAdmin: true,
};

const COPY = {
  type: {
    organizationId: ORG_A,
    key: "copy_of",
    label: "is a copy of <b>",
    inverseLabel: "has a copy",
    fromKinds: ["object"],
  },
  version: 2,
};

function server(put: (s: Sent) => readonly [number, unknown]) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/relationship-types": [200, { types: [COPY] }],
    "PUT /api/relationship-types/copy_of": put,
    "PUT /api/relationship-types/photographed": put,
  });
}

describe("Settings › Relationships", () => {
  it("lists the types as text and changes one with the version read", async () => {
    const sent = server(() => [200, { type: COPY.type, version: 3 }]);
    renderAt("/settings/relationship-types");
    const table = await screen.findByRole("table", { name: "Relationship types" });
    expect(within(table).getByText("is a copy of <b>", { selector: "td" })).toBeTruthy();
    expect(within(table).getByText("Objects")).toBeTruthy();
    expect(within(table).getByText("any record")).toBeTruthy();
    await userEvent.click(within(table).getByRole("button", { name: /^Change/ }));
    const inverse = screen.getByRole("textbox", { name: /Read from the record linked to/ });
    await userEvent.clear(inverse);
    await userEvent.type(inverse, "has copies");
    const to = screen.getByRole("group", { name: "Records such a link may point to" });
    await userEvent.click(within(to).getByRole("checkbox", { name: "Files" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v2"');
    expect(put?.body).toEqual({
      type: {
        label: "is a copy of <b>",
        inverseLabel: "has copies",
        fromKinds: ["object"],
        toKinds: ["digital_asset"],
      },
    });
  });

  it("makes a new one with If-None-Match, and says the server's problem", async () => {
    const sent = server(() => [
      422,
      {
        error: "invalid",
        issues: [{ path: ["type"], code: "kinds_narrowed", message: "Invented problem." }],
      },
    ]);
    renderAt("/settings/relationship-types");
    await userEvent.click(await screen.findByRole("button", { name: "Add a relationship type" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Key/ }), "photographed");
    await userEvent.type(
      screen.getByRole("textbox", { name: /Read from the record that holds the link/ }),
      "photographed",
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: /Read from the record linked to/ }),
      "photographed by",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Invented problem.");
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.path).toBe("/api/relationship-types/photographed");
  });
});
