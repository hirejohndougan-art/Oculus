// @vitest-environment jsdom
// A record's storage panel (T-133f3): where it is with its folder, and
// "Calculate extent" giving a draft; hidden when the server won't say.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { fakeServer } from "../testing.fixtures";
import { StoragePanel } from "./StoragePanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RECORD = "e1111111-1111-4111-8111-111111111111";
const BOX = "a2222222-2222-4222-8222-222222222222";

function show() {
  const router = createMemoryRouter([{ path: "/", element: <StoragePanel recordId={RECORD} /> }]);
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("the record's storage panel", () => {
  it("says where the record is and drafts its extent", async () => {
    fakeServer({
      [`GET /api/records/${RECORD}/storage`]: [
        200,
        {
          whereabouts: {
            current: { id: BOX },
            currentLabel: "Invented Room › Box 12",
            position: "Folder 3",
            since: "2026-12-01",
            away: false,
          },
          history: [{ authorisedBy: "Someone Before" }, { authorisedBy: "Ada Invented" }],
        },
      ],
      [`GET /api/records/${RECORD}/extent`]: [
        200,
        {
          containers: 2,
          withoutProfile: 0,
          cubicFeet: 1.2,
          notInContainers: 1,
          draft: "1.2 cubic feet (2 containers)",
        },
      ],
    });
    show();
    const link = await screen.findByRole("link", { name: "Invented Room › Box 12" });
    expect(link.getAttribute("href")).toBe(`/storage/locations/${BOX}`);
    expect(screen.getByText(/Folder 3 since 2026-12-01/).textContent).toContain(
      "move authorised by Ada Invented",
    );
    await userEvent.click(screen.getByRole("button", { name: "Calculate extent" }));
    const status = await screen.findByText(/Draft extent/);
    expect(status.textContent).toContain("1.2 cubic feet (2 containers)");
    expect(status.textContent).toContain("1 of the records aren't in a container.");
  });

  it("stays hidden when the server won't say", async () => {
    const sent = fakeServer({
      [`GET /api/records/${RECORD}/storage`]: [403, { error: "not_permitted" }],
    });
    show();
    await vi.waitFor(() => {
      expect(sent.length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole("heading", { name: "Storage" })).toBeNull();
  });

  it("checks, then places records from their box and folder text (T-133e3)", async () => {
    const ROOM = "a1111111-1111-4111-8111-111111111111";
    const sent = fakeServer({
      [`GET /api/records/${RECORD}/storage`]: [200, { whereabouts: null, history: [] }],
      "GET /api/storage": [
        200,
        {
          levels: { levels: ["Room", "Shelf", "Box", "Folder"] },
          levelsVersion: 0,
          locations: [
            {
              location: { id: ROOM, kind: "storage", name: "Invented Room", level: 0 },
              version: 1,
            },
          ],
          profiles: [],
        },
      ],
      "POST /api/storage/text-links": (request) => {
        const apply = (request.body as { link: { apply: boolean } }).link.apply;
        return [
          200,
          {
            applied: apply,
            made: ["Invented Room › Box 4"],
            placed: [{ recordId: RECORD, label: "Invented Room › Box 4" }],
            unplaced: [{ recordId: BOX, text: "Shelf 3, Room B", reason: "unreadable" }],
          },
        ];
      },
    });
    show();
    expect(await screen.findByText("No location recorded yet.")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: /On which shelf or place/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Invented Room" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: /Day they were placed/ }),
      "2026-12-01",
    );
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    expect((await screen.findByText(/It would make 1 container/)).textContent).toContain(
      "place 1 record",
    );
    expect(screen.getByText(/Shelf 3, Room B/).textContent).toContain("isn't a list");
    await userEvent.click(screen.getByRole("button", { name: "Do it" }));
    expect(await screen.findByText(/Done: made 1 container/)).toBeTruthy();
    const posts = sent.filter((x) => x.method === "POST").map((x) => x.body);
    expect(posts).toEqual([
      { link: { placeId: ROOM, recordId: RECORD, movedOn: "2026-12-01", apply: false } },
      {
        link: {
          placeId: ROOM,
          recordId: RECORD,
          movedOn: "2026-12-01",
          apply: true,
          expect: { made: 1, placed: 1 },
        },
      },
    ]);
  });
});
