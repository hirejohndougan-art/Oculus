// @vitest-environment jsdom
// Settings › Relationships (T-155b2, D-318): the types listed with both
// labels and their kinds as text; a new one sent with If-None-Match, a
// change with the version read; the server's problem said in words.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsavedChanges } from "../idle/unsaved";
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

  it("never saves an older form over a colleague's newer change (S-2016)", async () => {
    let type = COPY;
    const puts: Sent[] = [];
    fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/relationship-types": () => [200, { types: [type] }],
      "PUT /api/relationship-types/copy_of": (s) => {
        puts.push(s);
        return s.headers["if-match"] === `"v${String(type.version)}"`
          ? [200, { type: type.type, version: type.version + 1 }]
          : [412, { error: "version_conflict", issues: [] }];
      },
    });
    const { queries } = renderAt("/settings/relationship-types");
    const table = await screen.findByRole("table", { name: "Relationship types" });
    await userEvent.click(within(table).getByRole("button", { name: /^Change/ }));
    const inverse = () =>
      screen.getByRole<HTMLInputElement>("textbox", { name: /Read from the record linked to/ });
    await userEvent.type(inverse(), " too");
    expect(hasUnsavedChanges()).toBe(true);
    // A colleague's change, and the list read again.
    type = { type: { ...COPY.type, inverseLabel: "was copied as" }, version: 3 };
    await queries.invalidateQueries({ queryKey: ["relationship-types"] });
    expect(await screen.findByText(/was changed somewhere else since you opened it/)).toBeTruthy();
    expect(inverse().value).toBe("has a copy too");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.headers["if-match"]).toBe('"v2"');
    await userEvent.click(
      await screen.findByRole("button", { name: "Load the latest version and discard my changes" }),
    );
    expect(inverse().value).toBe("was copied as");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(puts[1]?.headers["if-match"]).toBe('"v3"');
    });
  });

  it("asks for a key, and names one already in use (S-2016)", async () => {
    server(() => [412, { error: "version_conflict", issues: [] }]);
    renderAt("/settings/relationship-types");
    await userEvent.click(await screen.findByRole("button", { name: "Add a relationship type" }));
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    await userEvent.type(screen.getByRole("textbox", { name: /^Key/ }), "copy_of");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already has that key");
  });
});
