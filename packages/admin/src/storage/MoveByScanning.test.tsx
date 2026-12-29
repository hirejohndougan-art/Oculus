// @vitest-environment jsdom
// Move by scanning (T-145d): an item found by its ID number goes to a box
// through the ordinary move route; a box goes into another place by changing
// its parent with the version read; nothing is sent until confirmed; a
// code that finds nothing is said in words. Every place here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { localDay } from "./MoveByScanning";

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
const ROOM = "a1111111-1111-4111-8111-111111111111";
const BOX = "a2222222-2222-4222-8222-222222222222";
const SHELF = "a3333333-3333-4333-8333-333333333333";
const RECORD = "b1111111-1111-4111-8111-111111111111";
const box = { id: BOX, kind: "storage", name: "Box 12", parentId: ROOM, barcode: "INV-12" };
const shelf = { id: SHELF, kind: "storage", name: "Shelf 2", parentId: ROOM, barcode: "SH-2" };

function server(extra = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/storage": [
      200,
      { levels: { levels: [] }, levelsVersion: 0, locations: [], profiles: [] },
    ],
    "GET /api/storage/barcodes/inv-12": [
      200,
      { location: box, version: 3, label: "Room › Box 12" },
    ],
    "GET /api/storage/barcodes/sh-2": [
      200,
      { location: shelf, version: 2, label: "Room › Shelf 2" },
    ],
    ...extra,
  });
}

describe("move by scanning", () => {
  it("says today's date in the person's own day", () => {
    expect(localDay(new Date(2026, 11, 8, 23, 59))).toBe("2026-12-08");
  });

  it("moves an item found by its ID number, only after confirming", async () => {
    const sent = server({
      "GET /api/records?q=1975.12.3&limit=5": [
        200,
        { records: [{ recordId: RECORD, title: "Invented lantern" }], next: null },
      ],
      "POST /api/storage/moves": [201, {}],
    });
    renderAt(`/sites/${SITE_1}/move-by-scanning`);
    const field = await screen.findByRole("textbox", { name: /Scan the box or item to move/ });
    await userEvent.type(field, "1975.12.3{Enter}");
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the barcode of where it goes/ }),
      "inv-12{Enter}",
    );
    const confirm = await screen.findByRole("button", {
      name: "Move Invented lantern to Room › Box 12",
    });
    expect(sent.some((s) => s.path === "/api/storage/moves")).toBe(false);
    await userEvent.click(confirm);
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/storage/moves")).toBe(true);
    });
    const post = sent.find((s) => s.path === "/api/storage/moves");
    expect(post?.body).toEqual({
      move: { recordId: RECORD, locationId: BOX, movedOn: localDay(), reason: "rehousing" },
    });
    expect(await screen.findByText("Moved Invented lantern to Room › Box 12.")).toBeTruthy();
  });

  it("moves a box by changing its parent with the version read", async () => {
    const sent = server({
      [`PUT /api/storage/locations/${BOX}`]: [200, { location: box, version: 4 }],
    });
    renderAt(`/sites/${SITE_1}/move-by-scanning`);
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the box or item to move/ }),
      "inv-12{Enter}",
    );
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the barcode of where it goes/ }),
      "sh-2{Enter}",
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Move Box 12 to Room › Shelf 2" }),
    );
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toEqual({
      location: { kind: "storage", name: "Box 12", parentId: SHELF, barcode: "INV-12" },
    });
  });

  it("says when nothing has the code", async () => {
    server({ "GET /api/records?q=NOPE&limit=5": [200, { records: [], next: null }] });
    renderAt(`/sites/${SITE_1}/move-by-scanning`);
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the box or item to move/ }),
      "NOPE{Enter}",
    );
    expect((await screen.findByRole("alert")).textContent).toContain("No box has the barcode NOPE");
  });

  it("takes the next scan in place of one that found nothing, and drops old matches (S-1736)", async () => {
    server({
      "GET /api/records?q=1975.12&limit=5": [
        200,
        {
          records: [
            { recordId: RECORD, title: "Invented lantern" },
            { recordId: SHELF, title: "Invented lamp" },
          ],
          next: null,
        },
      ],
      "GET /api/records?q=NOPE&limit=5": [200, { records: [], next: null }],
    });
    renderAt(`/sites/${SITE_1}/move-by-scanning`);
    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: /Scan the box or item to move/,
    });
    await userEvent.type(field, "1975.12{Enter}");
    expect(await screen.findByRole("button", { name: "Invented lamp" })).toBeTruthy();
    // A scanner types where the focus is: over what is there, not after it.
    await userEvent.keyboard("NOPE{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("No box has the barcode NOPE");
    expect(screen.queryByRole("button", { name: "Invented lamp" })).toBeNull();
    await userEvent.keyboard("inv-12{Enter}");
    expect(await screen.findByText(/Box 12/)).toBeTruthy();
  });

  it("says why the server refused a move, in its words (S-1736)", async () => {
    server({
      [`PUT /api/storage/locations/${BOX}`]: [
        422,
        {
          issues: [{ path: ["parentId"], code: "inside_itself", message: "A box can't be in it." }],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/move-by-scanning`);
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the box or item to move/ }),
      "inv-12{Enter}",
    );
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Scan the barcode of where it goes/ }),
      "sh-2{Enter}",
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Move Box 12 to Room › Shelf 2" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("A box can't be in it.");
  });
});
