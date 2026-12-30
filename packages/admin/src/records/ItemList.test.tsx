// @vitest-environment jsdom
// Item records and the approval queue (T-046): loading, rows linking to the
// record, empty and error states, filters, search and paging sent as the
// list's query (never in the page's address), the working site in
// X-Oculus-Site, "+ Catalog an item" and "Waiting for review" only for
// people who may, and record text shown as text.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, openArea, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { forgetLists } from "./listMemory";
import { A1, RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const ROW = {
  recordId: RECORD_ID,
  title: "An invented lantern <img src=x onerror=alert(1)>",
  kind: "object",
  recordTypeKey: "lantern",
  siteId: SITE_1,
  state: "published",
  version: 3,
  updatedAt: "2026-11-24T11:00:00.000Z",
};

function server(routes: Record<string, Reply | ((s: never) => Reply)> = {}, review = false) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/records?page=1&limit=25": [200, { records: [ROW], next: null }],
    ...routes,
  });
}

describe("Item records", () => {
  it("lists the site's records with their status, linking each to its editor", async () => {
    const sent = server();
    const { router, container } = renderAt(`/sites/${SITE_1}`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Invented archive site" }),
    ).toBeTruthy();
    const link = await screen.findByRole("link", { name: ROW.title });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const row = link.closest("tr");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("Published")).toBeTruthy();
    expect(within(row as HTMLElement).getByText("Object · Lantern")).toBeTruthy();
    // On a phone the table becomes one card per record (S-544): the table
    // carries the card class, and the date is short, the full one as its title.
    expect(link.closest("table")?.className).toMatch(/cardTable/);
    const time = (row as HTMLElement).querySelector("time");
    expect(time?.getAttribute("dateTime")).toBe(ROW.updatedAt);
    expect(time?.getAttribute("title")).toBeTruthy();
    // Record text is text: no element was made from it.
    expect(container.querySelector("img")).toBeNull();
    const list = sent.find((s) => s.path.startsWith("/api/records?"));
    expect(list?.headers["x-oculus-site"]).toBe(SITE_1);
    // The wizard at first (S-931a).
    expect(screen.getByRole("link", { name: "+ Catalog an item" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/wizards/add-item`,
    );
    // Only the editor's route in the address.
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
    expect(router.state.location.search).toBe("");
  });

  it("keeps one set however often its button is pressed (S-1689)", async () => {
    const sent = server();
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    const form = screen.getByRole("form", { name: "Keep as a set" });
    await userEvent.type(within(form).getByRole("textbox"), "Lamps");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => {
      expect(sent.some((s) => s.path.startsWith("/api/sets/"))).toBe(true);
    });
    expect(sent.filter((s) => s.path.startsWith("/api/sets/"))).toHaveLength(1);
  });

  it("marks imported staff-only units, and units under one, in words beside the status (S-096b2)", async () => {
    const unit = {
      ...ROW,
      recordId: "6a1b8c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d",
      title: "Invented donor file",
      state: "draft",
      staffOnlyImport: { unit: true, above: false },
    };
    const under = {
      ...ROW,
      recordId: "7b2c9d3e-4f5a-4b6c-9d7e-8f9a0b1c2d3e",
      title: "Invented appraisal",
      state: "draft",
      staffOnlyImport: { unit: true, above: true },
    };
    const child = {
      ...ROW,
      recordId: "8c3d0e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      title: "Invented letter",
      state: "draft",
      staffOnlyImport: { unit: false, above: true },
    };
    server({
      "GET /api/records?page=1&limit=25": [200, { records: [ROW, unit, under, child], next: null }],
    });
    renderAt(`/sites/${SITE_1}`);
    const rowOf = async (title: string) =>
      (await screen.findByRole("link", { name: title })).closest("tr") as HTMLElement;
    const marked = "Marked staff-only: read before publishing";
    expect(within(await rowOf("Invented donor file")).getByText(marked)).toBeTruthy();
    // A unit both marked and under a marked one is told about its own mark first.
    expect(within(await rowOf("Invented appraisal")).getByText(marked)).toBeTruthy();
    expect(
      within(await rowOf("Invented letter")).getByText("Under a staff-only unit"),
    ).toBeTruthy();
    const plain = await rowOf(ROW.title);
    expect(within(plain).queryByText(marked)).toBeNull();
    expect(within(plain).queryByText("Under a staff-only unit")).toBeNull();
  });

  it("flags a record the latest inventory found missing (S-501)", async () => {
    server({
      "GET /api/missing-records": [
        200,
        {
          missing: [
            {
              recordId: RECORD_ID,
              title: "An invented lantern",
              siteId: SITE_1,
              inventoryId: "c1111111-1111-4111-8111-111111111111",
              inventoryName: "Invented Room A",
              since: "2026-12-15T11:00:00.000Z",
              expectedLabel: null,
            },
          ],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}`);
    const link = await screen.findByRole("link", { name: ROW.title });
    const row = link.closest("tr") as HTMLElement;
    expect(await within(row).findByText("Missing since 2026-12-15")).toBeTruthy();
  });

  it("says when the site has no records, and when nothing matches", async () => {
    server({ "GET /api/records?page=1&limit=25": [200, { records: [], next: null }] });
    renderAt(`/sites/${SITE_1}`);
    expect(await screen.findByText("This site has no records yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Catalog the first item" })).toBeTruthy();
  });

  it("says when the list can't be loaded, and tries again", async () => {
    let calls = 0;
    server({
      "GET /api/records?page=1&limit=25": () => {
        calls += 1;
        return calls === 1
          ? [429, { error: "rate_limited" }]
          : [200, { records: [ROW], next: null }];
      },
    });
    renderAt(`/sites/${SITE_1}`);
    expect(await screen.findByText(/The records couldn't be loaded/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load the records again" }));
    expect(await screen.findByRole("link", { name: ROW.title })).toBeTruthy();
  });

  it("searches, filters and orders with the list's query, keeping the address clean", async () => {
    const sent = server({ "GET /api/records?*": [200, { records: [ROW], next: null, total: 1 }] });
    const { router } = renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    const asked = (path: string) =>
      waitFor(() => {
        expect(sent.some((s) => s.path === `/api/records?${path}`)).toBe(true);
      });

    await userEvent.click(screen.getByRole("button", { name: /Order/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Title, A to Z" }));
    await asked("sort=title&dir=asc&page=1&limit=25");

    // A search comes best match first, and can be ordered by a column too.
    await userEvent.type(screen.getByLabelText(/Search this site's records/), "lantern{Enter}");
    await asked("q=lantern&page=1&limit=25");
    await userEvent.click(await screen.findByRole("button", { name: "Status" }));
    await asked("q=lantern&sort=state&dir=asc&page=1&limit=25");
    expect(router.state.location.search).toBe("");

    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await userEvent.click(screen.getByRole("button", { name: /Any status/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Published" }));
    await asked("state=published&sort=state&dir=asc&page=1&limit=25");
  });

  it("offers every kind of record, with no record types made (S-3500)", async () => {
    const sent = server({
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/records?*": [200, { records: [ROW], next: null, total: 1 }],
    });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    await userEvent.click(screen.getByRole("button", { name: /Any type/ }));
    expect((await screen.findAllByRole("option")).length).toBe(7);
    await userEvent.click(screen.getByRole("option", { name: "Place" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/records?kind=place&page=1&limit=25")).toBe(true);
    });
  });

  it("orders by a column's heading, and the other way when pressed again (S-3500)", async () => {
    const sent = server({ "GET /api/records?*": [200, { records: [ROW], next: null, total: 1 }] });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    const heading = (name: string) => screen.getByRole("columnheader", { name });
    expect(heading("Last changed").getAttribute("aria-sort")).toBe("descending");
    for (const [name, sort] of [
      ["Title", "title"],
      ["Kind and type", "kind"],
      ["Status", "state"],
    ] as const) {
      await userEvent.click(within(heading(name)).getByRole("button"));
      expect(heading(name).getAttribute("aria-sort")).toBe("ascending");
      await userEvent.click(within(heading(name)).getByRole("button"));
      expect(heading(name).getAttribute("aria-sort")).toBe("descending");
      for (const dir of ["asc", "desc"]) {
        expect(sent.map((s) => s.path)).toContain(
          `/api/records?sort=${sort}&dir=${dir}&page=1&limit=25`,
        );
      }
    }
  });

  it("says how many pages there are and goes to one by its number (S-3500)", async () => {
    const reply: Reply = [200, { records: [ROW], next: null, total: 1234 }];
    const sent = server({
      "GET /api/records?page=1&limit=25": reply,
      "GET /api/records?*": reply,
    });
    renderAt(`/sites/${SITE_1}`);
    expect(await screen.findByText("Records, page 1 of 50 (1,234 records)")).toBeTruthy();
    const pager = within(await screen.findByRole("navigation", { name: "Pages" }));
    expect(pager.getByText("of 50")).toBeTruthy();
    const box = pager.getByRole("textbox", { name: "Page" });
    const goTo = async (typed: string) => {
      await userEvent.clear(box);
      await userEvent.type(box, `${typed}{Enter}`);
    };
    await goTo("37");
    expect(await screen.findByText(/page 37 of 50/)).toBeTruthy();
    expect(sent.at(-1)?.path).toBe("/api/records?page=37&limit=25");
    // Past the end is the end; not a number changes nothing.
    await goTo("900");
    expect(await screen.findByText(/page 50 of 50/)).toBeTruthy();
    await goTo("x");
    expect((box as HTMLInputElement).value).toBe("50");
    await userEvent.click(pager.getByRole("button", { name: "First page" }));
    expect(await screen.findByText(/page 1 of 50/)).toBeTruthy();
    await userEvent.click(pager.getByRole("button", { name: "Last page" }));
    expect(await screen.findByText(/page 50 of 50/)).toBeTruthy();
    // More on a page: the same records stay in sight.
    await userEvent.click(pager.getByRole("button", { name: /Records on a page/ }));
    await userEvent.click(await screen.findByRole("option", { name: "100" }));
    expect(await screen.findByText(/page 13 of 13/)).toBeTruthy();
  });

  it("goes back to the last page there is when records left meanwhile (S-3500)", async () => {
    server({
      "GET /api/records?page=1&limit=25": [200, { records: [ROW], next: null, total: 60 }],
      "GET /api/records?page=3&limit=25": [200, { records: [], next: null, total: 30 }],
      "GET /api/records?page=2&limit=25": [200, { records: [ROW], next: null, total: 30 }],
    });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    await userEvent.click(await screen.findByRole("button", { name: "Last page" }));
    expect(await screen.findByText(/page 2 of 2/)).toBeTruthy();
  });

  it("offers neither cataloging nor the queue to people who may not", async () => {
    server({ "GET /api/working-site": [200, { createKinds: [], review: false }] });
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).getByRole("link", { name: "Items" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Waiting for review" })).toBeNull();
    expect(screen.queryByRole("link", { name: "+ Catalog an item" })).toBeNull();
    // Nor boxes to tick, with nothing they could do to what is ticked (S-3510).
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("Waiting for review", () => {
  it("lists the records sent for review, for people who may publish", async () => {
    server(
      {
        "GET /api/review-queue?limit=25": [
          200,
          {
            records: [
              {
                id: RECORD_ID,
                kind: "object",
                title: "A record to check",
                siteId: SITE_1,
                version: 4,
                updatedAt: "2026-11-24T11:00:00.000Z",
              },
            ],
            next: null,
          },
        ],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Waiting for review" }),
    ).toBeTruthy();
    const link = await screen.findByRole("link", { name: "A record to check" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const nav = screen.getByRole("navigation", { name: "Items" });
    const current = within(nav).getByRole("link", { name: "Waiting for review" });
    expect(current.getAttribute("aria-current")).toBe("page");
  });

  it("says how many files were added after a record was sent for review (S-112)", async () => {
    server(
      {
        "GET /api/review-queue?limit=25": [
          200,
          {
            records: [
              {
                id: RECORD_ID,
                kind: "digital_asset",
                title: "An asset to check",
                siteId: SITE_1,
                version: 2,
                updatedAt: "2026-11-24T11:00:00.000Z",
                filesSinceListed: 2,
              },
            ],
            next: null,
          },
        ],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    await screen.findByRole("link", { name: "An asset to check" });
    expect(
      screen.getByText(
        "2 files were added after it was sent for review: check them before publishing.",
      ),
    ).toBeTruthy();
  });

  it("tells anyone else the list is for people who may publish", async () => {
    server({ "GET /api/review-queue?limit=25": [403, { error: "not_permitted" }] });
    renderAt(`/sites/${SITE_1}/review`);
    expect(await screen.findByText(/Only people who may publish see this list/)).toBeTruthy();
  });

  it("says when nothing is waiting", async () => {
    server({ "GET /api/review-queue?limit=25": [200, { records: [], next: null }] }, true);
    renderAt(`/sites/${SITE_1}/review`);
    expect(await screen.findByText("Nothing is waiting for review.")).toBeTruthy();
  });
});

describe("Changes waiting for approval (T-049)", () => {
  const CHANGE = {
    id: "5f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e",
    recordId: RECORD_ID,
    recordTitle: "An invented lantern <img src=x onerror=alert(1)>",
    siteId: SITE_1,
    baseVersion: 3,
    reason: "The wick was replaced.",
    proposedAt: "2026-11-30T09:00:00.000Z",
    state: "pending",
  };
  const OTHER_SITE = { ...CHANGE, id: "6f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e", siteId: "elsewhere" };
  const EMPTY_QUEUE = {
    "GET /api/review-queue?limit=25": [200, { records: [], next: null }],
  } as const;

  it("lists this site's proposed changes, as text, and approves one with a reason", async () => {
    let decided = false;
    const sent = server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": () => [200, { changes: decided ? [] : [CHANGE, OTHER_SITE] }],
        [`POST /api/proposals/${CHANGE.id}/approve`]: () => {
          decided = true;
          return [200, { change: { ...CHANGE, state: "approved" } }];
        },
      },
      true,
    );
    const { container } = renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const link = await within(section).findByRole("link", { name: CHANGE.recordTitle });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    expect(within(section).getByText(/The wick was replaced\./)).toBeTruthy();
    // Only this site's changes, and record text stays text.
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(container.querySelector("img")).toBeNull();

    const user = userEvent.setup();
    await user.type(
      within(section).getByLabelText("Your reason (optional)"),
      "Checked the object.",
    );
    await user.click(within(section).getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(sent.some((r) => r.path === `/api/proposals/${CHANGE.id}/approve`)).toBe(true);
    });
    const post = sent.find((r) => r.path === `/api/proposals/${CHANGE.id}/approve`);
    expect(post?.body).toEqual({ reason: "Checked the object." });
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(await within(section).findByText("No changes are waiting for approval.")).toBeTruthy();
    // The row is gone: what happened is said in a status message, and focus
    // is on the section's heading, not lost with the button.
    expect(within(section).getByRole("status").textContent).toContain(
      "Approved and published: the change of An invented lantern",
    );
    expect(document.activeElement).toBe(
      within(section).getByRole("heading", { name: "Changes waiting for approval" }),
    );
  });

  it("lets the person who proposed a change withdraw it, and nobody else's (S-098b)", async () => {
    const MINE = { ...CHANGE, proposedBy: "00000000-0000-4000-8000-0000000000ff" };
    const THEIRS = {
      ...CHANGE,
      id: "7f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e",
      recordTitle: "Someone else's invented change",
      proposedBy: "00000000-0000-4000-8000-0000000000aa",
    };
    let withdrawn = false;
    const sent = server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": () => [200, { changes: withdrawn ? [THEIRS] : [MINE, THEIRS] }],
        [`POST /api/proposals/${MINE.id}/withdraw`]: () => {
          withdrawn = true;
          return [200, { change: { ...MINE, state: "withdrawn" } }];
        },
      },
      // Someone who may not publish: no Approve or Reject, but their own to withdraw.
      false,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const own = await within(section).findByRole("group", {
      name: `Your change of ${MINE.recordTitle}`,
    });
    expect(within(own).getByText("You proposed this change.")).toBeTruthy();
    expect(within(section).getAllByRole("button", { name: "Withdraw my change" })).toHaveLength(1);
    expect(within(section).queryByRole("button", { name: "Approve" })).toBeNull();
    const user = userEvent.setup();
    await user.click(within(own).getByRole("button", { name: "Withdraw my change" }));
    await waitFor(() => {
      expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    });
    const post = sent.find((r) => r.path === `/api/proposals/${MINE.id}/withdraw`);
    expect(post?.method).toBe("POST");
    expect(post?.body).toBeUndefined();
    expect(within(section).getByRole("status").textContent).toContain(
      "Withdrawn: your change of An invented lantern",
    );
    expect(within(section).queryByRole("button", { name: "Withdraw my change" })).toBeNull();
    expect(document.activeElement).toBe(
      within(section).getByRole("heading", { name: "Changes waiting for approval" }),
    );
  });

  it("links the page for someone who catalogs but can't publish only while changes are reviewed (S-098b)", async () => {
    const STEP = "GET /api/organization/approval-step";
    server({ ...EMPTY_QUEUE, [STEP]: [200, { required: true }] }, false);
    const first = renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    // One of the tabs of Items (T-204a).
    const nav = await openArea("Items");
    const link = await within(nav).findByRole("link", { name: "Waiting for review" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/review`);
    first.unmount();
    cleanup();
    // The step off: as before, no link for them.
    server({ ...EMPTY_QUEUE, [STEP]: [200, { required: false }] }, false);
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    await waitFor(() => {
      expect(
        within(document.body).queryByRole("link", {
          name: "Waiting for review",
          hidden: true,
        }),
      ).toBeNull();
    });
    // Someone who can't catalog here either gets none, step on or not.
    cleanup();
    server(
      {
        ...EMPTY_QUEUE,
        [STEP]: [200, { required: true }],
        "GET /api/working-site": [200, { createKinds: [], review: false }],
      },
      false,
    );
    renderAt(`/sites/${SITE_1}`);
    await screen.findByRole("link", { name: ROW.title });
    expect(
      within(screen.getByRole("navigation", { name: "Oculus" })).queryByRole("link", {
        name: "Waiting for review",
        hidden: true,
      }),
    ).toBeNull();
  });

  it("says why a withdrawal wasn't taken", async () => {
    const MINE = { ...CHANGE, proposedBy: "00000000-0000-4000-8000-0000000000ff" };
    server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": [200, { changes: [MINE] }],
        [`POST /api/proposals/${MINE.id}/withdraw`]: [409, { error: "not_pending" }],
      },
      false,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    await userEvent.click(
      await within(section).findByRole("button", { name: "Withdraw my change" }),
    );
    expect(
      await within(section).findByText("This change has already been decided or withdrawn."),
    ).toBeTruthy();
  });

  it("says when more changes wait than are shown, and shows the next ones when asked (S-098b)", async () => {
    const LATER = {
      ...CHANGE,
      id: "8f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e",
      recordTitle: "A later invented change",
    };
    const sent = server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": [200, { changes: [CHANGE], next: "cursor one" }],
        "GET /api/proposals?after=cursor%20one": [200, { changes: [LATER], next: null }],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    expect(
      await within(section).findByText("More changes are waiting than are shown here."),
    ).toBeTruthy();
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    await userEvent.click(within(section).getByRole("button", { name: "Show more changes" }));
    expect(await within(section).findByRole("link", { name: LATER.recordTitle })).toBeTruthy();
    expect(within(section).getAllByRole("listitem")).toHaveLength(2);
    expect(within(section).getByRole("status").textContent).toContain("1 more change shown.");
    // Nothing follows: the word and the button go.
    expect(within(section).queryByText("More changes are waiting than are shown here.")).toBeNull();
    expect(within(section).queryByRole("button", { name: "Show more changes" })).toBeNull();
    expect(sent.some((r) => r.path === "/api/proposals?after=cursor%20one")).toBe(true);
  });

  it("lists a change of a record that belongs to no site, and names whose change each button decides", async () => {
    server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": [200, { changes: [{ ...CHANGE, siteId: null }] }],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const group = await within(section).findByRole("group", {
      name: `Decide the change of ${CHANGE.recordTitle}`,
    });
    expect(within(group).getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Reject" })).toBeTruthy();
  });

  describe("what a change does, shown before the decision (S-098a)", () => {
    const DETAIL = {
      ...CHANGE,
      request: {
        draft: {
          siteId: SITE_1,
          kind: "object",
          title: "An invented lantern",
          templateKey: "t-object",
          fields: { note: "Tin, with <b>a new wick</b>.", provenance: "Found on the dock." },
        },
        options: {},
      },
    };
    const detailRoute = `GET /api/proposals/${CHANGE.id}`;
    const recordRoute = `GET /api/records/${RECORD_ID}`;
    const show = { name: "Show what this change does" };

    it("reads the draft and the record only when asked, and lists each field now and as proposed", async () => {
      const sent = server(
        {
          ...EMPTY_QUEUE,
          "GET /api/proposals": [200, { changes: [CHANGE] }],
          "GET /api/templates": [200, TEMPLATES_REPLY],
          [detailRoute]: [200, { change: DETAIL }],
          [recordRoute]: [200, recordReply({ state: "published" })],
        },
        true,
      );
      const { container } = renderAt(`/sites/${SITE_1}/review`);
      const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
      const group = await within(section).findByRole("group", {
        name: `What the change of ${CHANGE.recordTitle} does`,
      });
      const button = within(group).getByRole("button", show);
      expect(button.getAttribute("aria-expanded")).toBe("false");
      // Nothing of the draft is read until someone asks.
      expect(sent.some((r) => r.path === `/api/proposals/${CHANGE.id}`)).toBe(false);

      const user = userEvent.setup();
      await user.click(button);
      const table = await within(group).findByRole("table");
      const rows = [...table.querySelectorAll("tr")].map((row) =>
        [...row.querySelectorAll("th, td")].map((c) => c.textContent),
      );
      expect(rows).toEqual([
        ["Field", "Now", "Proposed"],
        ["Web link", "Bad link · url: javascript:alert(1)", "(none)"],
        ["Note", "Tin.", "Tin, with <b>a new wick</b>."],
        ["Provenance", "(none)", "Found on the dock."],
      ]);
      // The draft's text is text, and nothing in it became a link.
      expect(container.querySelector("b")).toBeNull();
      expect(within(table).queryByRole("link")).toBeNull();
      expect(within(group).queryByText(/has been saved since/)).toBeNull();
      expect(within(group).queryByText(/ID numbers/)).toBeNull();
      for (const path of [`/api/proposals/${CHANGE.id}`, `/api/records/${RECORD_ID}`]) {
        expect(sent.find((r) => r.path === path)?.headers["x-oculus-site"]).toBe(SITE_1);
      }
      const hide = within(group).getByRole("button", { name: "Hide what this change does" });
      expect(hide.getAttribute("aria-expanded")).toBe("true");
      await user.click(hide);
      expect(within(group).queryByRole("table")).toBeNull();
    });

    it("warns when the record was saved since, shows proposed ID numbers, and says when nothing changes", async () => {
      server(
        {
          ...EMPTY_QUEUE,
          "GET /api/proposals": [200, { changes: [CHANGE] }],
          "GET /api/templates": [200, TEMPLATES_REPLY],
          [detailRoute]: [
            200,
            {
              change: {
                ...DETAIL,
                request: {
                  draft: recordReply().record,
                  options: {
                    identifiers: {
                      current: [{ type: "accession", value: "1986.4.1" }],
                      former: [{ type: "accession", value: "X-12" }],
                    },
                  },
                },
              },
            },
          ],
          [recordRoute]: [200, recordReply({ state: "published", version: 5 })],
        },
        true,
      );
      renderAt(`/sites/${SITE_1}/review`);
      const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
      const user = userEvent.setup();
      await user.click(await within(section).findByRole("button", show));
      expect(
        await within(section).findByText(
          /it is at version 5; the change started from version 3\), so the change can't be applied/,
        ),
      ).toBeTruthy();
      expect(
        within(section).getByText("The proposed fields are the same as the record's now."),
      ).toBeTruthy();
      expect(within(section).queryByRole("table")).toBeNull();
      expect(within(section).getByText("Current: 1986.4.1 · type: accession")).toBeTruthy();
      expect(within(section).getByText("Former: X-12 · type: accession")).toBeTruthy();
    });

    it("says so when the change or its record is gone, or what was proposed isn't a record", async () => {
      server(
        {
          ...EMPTY_QUEUE,
          "GET /api/proposals": [
            200,
            { changes: [CHANGE, { ...CHANGE, id: OTHER_SITE.id, recordTitle: "Another" }] },
          ],
          "GET /api/templates": [200, TEMPLATES_REPLY],
          [detailRoute]: [200, { change: DETAIL }],
          [`GET /api/proposals/${OTHER_SITE.id}`]: [
            200,
            { change: { ...DETAIL, id: OTHER_SITE.id, request: { draft: "text", options: {} } } },
          ],
          [recordRoute]: (() => {
            let asked = 0;
            return () => {
              asked += 1;
              return asked === 1 ? [404, { error: "not_found" }] : [200, recordReply()];
            };
          })(),
        },
        true,
      );
      renderAt(`/sites/${SITE_1}/review`);
      const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
      const user = userEvent.setup();
      const buttons = await within(section).findAllByRole("button", show);
      const [first, second] = buttons;
      if (first === undefined || second === undefined || buttons.length !== 2) {
        throw new Error("two changes were expected");
      }
      await user.click(first);
      expect(
        await within(section).findByText(/The change or its record can't be read any more/),
      ).toBeTruthy();
      await user.click(second);
      expect(await within(section).findByText(/what was proposed isn't a record/)).toBeTruthy();
      // Deciding is still offered: the server decides either way.
      expect(within(section).getAllByRole("button", { name: "Reject" })).toHaveLength(2);
    });
  });

  it("says why a decision was refused", async () => {
    server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": [200, { changes: [CHANGE] }],
        [`POST /api/proposals/${CHANGE.id}/reject`]: [
          409,
          { error: "not_pending", issues: [{ code: "not_pending", path: ["changeId"] }] },
        ],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const user = userEvent.setup();
    await user.click(await within(section).findByRole("button", { name: "Reject" }));
    expect(
      await within(section).findByText("Someone has already decided this change."),
    ).toBeTruthy();
  });

  it("says so when the proposer may no longer edit the record (S-086a)", async () => {
    server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": [200, { changes: [CHANGE] }],
        [`POST /api/proposals/${CHANGE.id}/approve`]: [
          409,
          {
            error: "proposer_not_permitted",
            issues: [{ code: "proposer_not_permitted", path: [] }],
          },
        ],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const user = userEvent.setup();
    await user.click(await within(section).findByRole("button", { name: "Approve" }));
    expect(
      await within(section).findByText(/may no longer edit this record, so it can't be approved/),
    ).toBeTruthy();
  });

  it("shows what is waiting, without the buttons, to someone who may edit but not publish here", async () => {
    // The server lists a record's changes to its editors too; `review` is
    // false for someone who may not publish on the site.
    server({ ...EMPTY_QUEUE, "GET /api/proposals": [200, { changes: [CHANGE] }] }, false);
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    expect(await within(section).findByRole("link", { name: CHANGE.recordTitle })).toBeTruthy();
    expect(
      within(section).getByText("Someone who may publish on this site approves or rejects it."),
    ).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(section).queryByRole("button", { name: "Reject" })).toBeNull();
    expect(within(section).queryByLabelText("Your reason (optional)")).toBeNull();
  });

  it("tells a page out of date from a missing permission, and reads the list again after a refusal", async () => {
    let asked = 0;
    let gone = false;
    server(
      {
        ...EMPTY_QUEUE,
        "GET /api/proposals": () => {
          asked += 1;
          return [200, { changes: gone ? [] : [CHANGE] }];
        },
        [`POST /api/proposals/${CHANGE.id}/approve`]: [403, { error: "csrf_failed" }],
        [`POST /api/proposals/${CHANGE.id}/reject`]: () => {
          gone = true;
          return [404, { error: "not_found" }];
        },
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Changes waiting for approval" });
    const user = userEvent.setup();
    await user.click(await within(section).findByRole("button", { name: "Approve" }));
    expect(
      await within(section).findByText("This page is out of date. Reload it and try again."),
    ).toBeTruthy();
    expect(within(section).queryByText(/You don't have permission/)).toBeNull();
    const before = asked;
    await user.click(await within(section).findByRole("button", { name: "Reject" }));
    // The change was decided or removed meanwhile: the list is read again
    // and the row, with its buttons, goes.
    expect(await within(section).findByText("No changes are waiting for approval.")).toBeTruthy();
    expect(asked).toBeGreaterThan(before);
  });

  it("shows nothing when the server refuses the list", async () => {
    server({ ...EMPTY_QUEUE, "GET /api/proposals": [403, { error: "not_permitted" }] }, true);
    renderAt(`/sites/${SITE_1}/review`);
    expect(await screen.findByText("Nothing is waiting for review.")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Changes waiting for approval" })).toBeNull();
    });
  });
});

describe("Files waiting for approval (S-082)", () => {
  const HOLD = {
    id: "7f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e",
    recordId: RECORD_ID,
    recordTitle: "An invented scan <img src=x onerror=alert(1)>",
    siteId: SITE_1,
    change: "attach",
    proposedAt: "2026-11-30T09:00:00.000Z",
    mayDecide: true,
    file: { name: "page 1 <b>.png", size: 2048, mediaType: "image/png" },
  };
  const QUEUES = {
    "GET /api/review-queue?limit=25": [200, { records: [], next: null }],
    "GET /api/proposals": [200, { changes: [] }],
  } as const;

  it("has no section when nothing waits", async () => {
    server({ ...QUEUES, "GET /api/file-holds": [200, { holds: [] }] }, true);
    renderAt(`/sites/${SITE_1}/review`);
    expect(await screen.findByText("No changes are waiting for approval.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Files waiting for approval" })).toBeNull();
  });

  it("lists this site's waiting files as text and approves one", async () => {
    let decided = false;
    const sent = server(
      {
        ...QUEUES,
        "GET /api/file-holds": () => [
          200,
          { holds: decided ? [] : [HOLD, { ...HOLD, id: "other", siteId: "elsewhere" }] },
        ],
        [`POST /api/file-holds/${HOLD.id}/approve`]: () => {
          decided = true;
          return [200, { fileKept: true }];
        },
      },
      true,
    );
    const { container } = renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Files waiting for approval" });
    const link = within(section).getByRole("link", { name: HOLD.recordTitle });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(within(section).getByText(/Add page 1 <b>\.png \(2\.0 KB, image\/png\)/)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    await userEvent.click(within(section).getByRole("button", { name: "Approve page 1 <b>.png" }));
    expect(await within(section).findByText("No files are waiting for approval.")).toBeTruthy();
    expect(within(section).getByRole("status").textContent).toContain(
      "Approved: page 1 <b>.png on An invented scan",
    );
    expect(document.activeElement).toBe(
      within(section).getByRole("heading", { name: "Files waiting for approval" }),
    );
    const post = sent.find((r) => r.path === `/api/file-holds/${HOLD.id}/approve`);
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(post?.body).toBeUndefined();
  });

  it("offers no decision to someone who may not publish the record, and words a removal", async () => {
    server(
      {
        ...QUEUES,
        "GET /api/file-holds": [200, { holds: [{ ...HOLD, change: "remove", mayDecide: false }] }],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Files waiting for approval" });
    expect(within(section).getByText(/Remove page 1 <b>\.png/)).toBeTruthy();
    expect(within(section).queryByRole("button")).toBeNull();
    expect(
      within(section).getByText("Someone who may publish this record approves or rejects it."),
    ).toBeTruthy();
  });

  it("says when someone else decided first", async () => {
    server(
      {
        ...QUEUES,
        "GET /api/file-holds": [200, { holds: [{ ...HOLD, change: "remove" }] }],
        [`POST /api/file-holds/${HOLD.id}/reject`]: [409, { error: "not_pending" }],
      },
      true,
    );
    renderAt(`/sites/${SITE_1}/review`);
    const section = await screen.findByRole("region", { name: "Files waiting for approval" });
    await userEvent.click(within(section).getByRole("button", { name: "Keep page 1 <b>.png" }));
    expect((await within(section).findByRole("alert")).textContent).toContain(
      "Someone has already decided this.",
    );
  });
});
