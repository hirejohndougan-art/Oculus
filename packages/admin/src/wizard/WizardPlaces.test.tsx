// @vitest-environment jsdom
// Wizards on the screens for their own areas (S-931a, b, c): the main button
// opens the wizard until the person picks the full form, and back; a
// screen shows only its own unfinished wizards, to pick up, delete or leave;
// every wizard can be reached from some screen, by those who may; and Move,
// Lend and Deaccession open with the item already filled in. Every name is
// invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import { forgetLists } from "../records/listMemory";
import {
  A1,
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  READER,
  recordReply,
} from "../records/records.fixtures";
import {
  SITE_1,
  SITE_2,
  fakeServer,
  me,
  renderAt,
  type Handler,
  type Reply,
} from "../testing.fixtures";
import { namesRecord } from "./DraftList";
import { WIZARDS } from "./registry";
import { keepWay, readWay } from "./way";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();
  forgetLists();
  applyAdminLanguage("en");
});

const USER = "00000000-0000-4000-8000-0000000000ff";
const A2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
const ALL_KINDS = ["object", "archival_unit", "digital_asset", "agent", "place", "event"];
const EVERYTHING = {
  createKinds: ALL_KINDS,
  edit: true,
  review: false,
  design: false,
  view: true,
  roles: ["site_manager"],
  donors: true,
};
const NOTHING = {
  ...EVERYTHING,
  createKinds: [],
  edit: false,
  roles: ["read_only"],
  donors: false,
};
const PEOPLE = {
  people: [],
  truncated: false,
  rights: { systemManager: true, manageSites: [SITE_1], manageAccounts: true },
};

const draft = (n: number, wizard: string, label: string) => ({
  id: `d000000${String(n)}-0000-4000-8000-000000000000`,
  wizard,
  label,
  version: 3,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: `2026-12-2${String(n % 4)}T10:00:00.000Z`,
});

type Route = Reply | Handler;
function server(extra: Record<string, Route> = {}, abilities: unknown = EVERYTHING) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, abilities],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/records?limit=25": [200, { records: [], next: null }],
    "GET /api/wizard-drafts": [200, { drafts: [] }],
    "GET /api/accessions": [200, { accessions: [], next: null }],
    "GET /api/loans": [200, { loans: [] }],
    "GET /api/intakes": [200, { intakes: [] }],
    "GET /api/exits": [200, { exits: [] }],
    "GET /api/deaccessions": [200, { deaccessions: [] }],
    "GET /api/deed-templates": [200, { templates: [] }],
    "GET /api/deed-templates/starters": [200, { starters: [] }],
    "GET /api/people": [200, PEOPLE],
    "GET /api/roles": [200, { roles: [] }],
    "GET /api/storage": [
      200,
      { levels: { levels: [] }, levelsVersion: 0, profiles: [], locations: [] },
    ],
    [`GET /api/records/${RECORD_ID}`]: [200, recordReply()],
    ...extra,
  });
}

/** The screen each wizard is on (S-931c), by address. */
const SCREENS: Readonly<Record<string, readonly string[]>> = {
  [`/sites/${SITE_1}`]: ["add-item", "reconcile"],
  [`/sites/${SITE_1}/records/${RECORD_ID}`]: ["move-objects", "add-loan", "deaccession"],
  [`/sites/${SITE_1}/authorities`]: ["add-person"],
  [`/sites/${SITE_1}/import-spreadsheet`]: ["import-spreadsheet"],
  [`/sites/${SITE_1}/move-by-scanning`]: ["move-objects"],
  "/accessions": ["add-donation", "deed-of-gift"],
  "/deeds": ["deed-of-gift", "add-donation"],
  "/deed-templates": ["add-deed-form"],
  "/loans": ["add-loan", "add-borrow", "loan-send", "loan-receive", "loan-return"],
  "/intakes": ["add-object-entry"],
  "/exits": ["add-object-exit"],
  "/deaccessions": ["deaccession"],
  "/people": ["add-team-member"],
};

/** The wizards the page's own part links to (not the sidebar). */
function started(): string[] {
  const main = screen.getByRole("main");
  return within(main)
    .queryAllByRole("link")
    .map((l) => /\/wizards\/([a-z-]+)(\?item=.*)?$/.exec(l.getAttribute("href") ?? "")?.[1] ?? "")
    .filter((k) => k !== "");
}

describe("each wizard on the screen for its area (S-931c)", () => {
  it.each(Object.entries(SCREENS))("%s starts %j", async (path, keys) => {
    server();
    renderAt(path);
    await waitFor(() => {
      expect([...new Set(started())].sort()).toEqual([...keys].sort());
    });
  });

  it("loses none: every wizard is on some screen", () => {
    const placed = new Set(Object.values(SCREENS).flat());
    expect([...placed].sort()).toEqual(
      WIZARDS()
        .map((w) => w.key)
        .sort(),
    );
    for (const w of WIZARDS()) expect(w.homes.length, w.key).toBeGreaterThan(0);
  });

  it.each(Object.keys(SCREENS))("%s offers none to someone who may only read", async (path) => {
    const sent = server(
      {
        [`GET /api/records/${RECORD_ID}`]: [200, recordReply({ can: READER })],
        "GET /api/people": [
          200,
          { ...PEOPLE, rights: { systemManager: false, manageSites: [], manageAccounts: false } },
        ],
      },
      NOTHING,
    );
    renderAt(path);
    // Everything the screen asks for has been answered.
    await waitFor(() => {
      expect(sent.some((s) => s.path.startsWith("/api/people"))).toBe(true);
      expect(
        screen.queryAllByRole("status").filter((s) => s.textContent.includes("Loading")),
      ).toEqual([]);
    });
    await screen.findAllByRole("heading");
    expect(started()).toEqual([]);
  });

  it("opens a wizard of the whole organization on the site it may be done on", async () => {
    server({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/working-site": (s) => [
        200,
        s.headers["x-oculus-site"] === SITE_2 ? EVERYTHING : NOTHING,
      ],
    });
    renderAt("/loans");
    const lend = await screen.findByRole("link", { name: "Lend an item" });
    expect(lend.getAttribute("href")).toBe(`/sites/${SITE_2}/wizards/add-loan`);
  });

  it("opens it on the site the person last worked in, the frame's one remembered site (S-932)", async () => {
    server({
      "GET /api/me": [200, me([A1, A2])],
    });
    // Chosen before, in this browser: the frame's own store (workingSite.ts).
    globalThis.localStorage.setItem(`oculus.site.${me([A1, A2]).userId}`, SITE_2);
    renderAt("/loans");
    const lend = await screen.findByRole("link", { name: "Lend an item" });
    expect(lend.getAttribute("href")).toBe(`/sites/${SITE_2}/wizards/add-loan`);
  });

  it("and on a site the person just had open", async () => {
    server({
      "GET /api/me": [200, me([A1, A2])],
    });
    const { router } = renderAt(`/sites/${SITE_2}`);
    await screen.findAllByRole("heading");
    await router.navigate("/loans");
    const lend = await screen.findByRole("link", { name: "Lend an item" });
    expect(lend.getAttribute("href")).toBe(`/sites/${SITE_2}/wizards/add-loan`);
  });

  it.each([
    ["Move", "move-objects", "What is moving? (required)"],
    ["Deaccession", "deaccession", "What is leaving the collection? (required)"],
  ])("%s opens from an item with that item filled in", async (name, key, question) => {
    const user = userEvent.setup();
    server();
    const { router } = renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const group = await screen.findByRole("group", { name: "With this item" });
    await user.click(within(group).getByRole("link", { name }));
    await screen.findByRole("heading", { name: question });
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/wizards/${key}`);
    expect(screen.getByRole("button", { name: "Remove An invented lantern" })).toBeTruthy();
  });

  it("Lend opens from an item with that item filled in", async () => {
    const user = userEvent.setup();
    server();
    renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const group = await screen.findByRole("group", { name: "With this item" });
    await user.click(within(group).getByRole("link", { name: "Lend" }));
    // The borrower is asked first; the item waits on its own step.
    await screen.findByRole("heading", { name: "Who is borrowing it? (required)" });
    for (let i = 0; i < 3; i += 1) {
      await user.click(screen.getByRole("button", { name: "Next" }));
    }
    await screen.findByRole("heading", { name: "Which items are going? (required)" });
    expect(screen.getByRole("button", { name: /An invented lantern off the loan/ })).toBeTruthy();
  });

  it("starts empty when the item can't be read", async () => {
    server({ [`GET /api/records/${RECORD_ID}`]: [404, { error: "not_found" }] });
    renderAt(`/sites/${SITE_1}/wizards/move-objects?item=${RECORD_ID}`);
    await screen.findByRole("heading", { name: "What is moving? (required)" });
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("the main button remembers (S-931a)", () => {
  it("opens the wizard at first, the full form once picked, and the wizard once picked again", async () => {
    const user = userEvent.setup();
    server();
    const mainLink = () => screen.findByRole("link", { name: "+ Catalog an item" });
    const { router } = renderAt(`/sites/${SITE_1}`);
    expect((await mainLink()).getAttribute("href")).toBe(`/sites/${SITE_1}/wizards/add-item`);
    await user.click(await mainLink());
    await user.click(await screen.findByRole("button", { name: "Use the full form" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/new`);
    });
    cleanup();
    // From then on: the form, on the list and its empty screen alike.
    const again = renderAt(`/sites/${SITE_1}`);
    expect((await mainLink()).getAttribute("href")).toBe(`/sites/${SITE_1}/records/new`);
    expect(
      (await screen.findByRole("link", { name: "Catalog the first item" })).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/new`);
    await user.click(await mainLink());
    await user.click(await screen.findByRole("link", { name: "Use the wizard" }));
    await waitFor(() => {
      expect(again.router.state.location.pathname).toBe(`/sites/${SITE_1}/wizards/add-item`);
    });
    cleanup();
    renderAt(`/sites/${SITE_1}`);
    expect((await mainLink()).getAttribute("href")).toBe(`/sites/${SITE_1}/wizards/add-item`);
  });

  it.each([
    ["/accessions", "+ Log a donation", "add-donation", "/accessions/new"],
    ["/intakes", "+ New intake", "add-object-entry", "/intakes/new"],
    ["/exits", "+ New object exit", "add-object-exit", "/exits/new"],
    ["/deaccessions", "+ Propose a deaccession", "deaccession", "/deaccessions/new"],
    ["/people", "+ Add a team member", "add-team-member", "/people/invite"],
    [
      `/sites/${SITE_1}/authorities`,
      "+ New person, family or organization",
      "add-person",
      `/sites/${SITE_1}/records/new?kind=agent`,
    ],
  ])("%s: %s goes to the wizard, or the form once picked", async (path, name, key, form) => {
    const user = userEvent.setup();
    server();
    renderAt(path);
    expect((await screen.findByRole("link", { name })).getAttribute("href")).toBe(
      `/sites/${SITE_1}/wizards/${key}`,
    );
    cleanup();
    keepWay(USER, key, "form");
    renderAt(path);
    await user.click(await screen.findByRole("link", { name }));
    // The full form offers the wizard at its top, which is remembered in turn.
    const back = await screen.findByRole("link", { name: "Use the wizard" });
    expect(back.getAttribute("href")).toBe(`/sites/${SITE_1}/wizards/${key}`);
    await user.click(back);
    expect(readWay(USER, key)).toBe("wizard");
    cleanup();
    keepWay(USER, key, "form");
    renderAt(path);
    expect((await screen.findByRole("link", { name })).getAttribute("href")).toBe(form);
  });

  it("is each person's own on a shared computer, and lasts the page without storage", () => {
    keepWay(USER, "add-item", "form");
    expect(readWay(USER, "add-item")).toBe("form");
    expect(readWay("someone-else", "add-item")).toBe("wizard");
    expect(readWay(USER, "add-person")).toBe("wizard");
    expect(readWay(undefined, "add-item")).toBe("wizard");
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("refused");
      },
      setItem: () => {
        throw new Error("refused");
      },
      clear: () => undefined,
    });
    keepWay("private", "add-item", "form");
    expect(readWay("private", "add-item")).toBe("form");
    keepWay("private", "add-item", "wizard");
    expect(readWay("private", "add-item")).toBe("wizard");
  });

  it("gives a person who may only add scans the full form, never a wizard with nothing in it", async () => {
    server({}, { ...NOTHING, createKinds: ["digital_asset"], roles: ["scanner"] });
    renderAt(`/sites/${SITE_1}`);
    expect(
      (await screen.findByRole("link", { name: "+ Catalog an item" })).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/new`);
  });
});

describe("unfinished wizards on their own screens (S-931b)", () => {
  const ITEM = draft(1, "add-item", "Shrimp boats");
  const LOAN = draft(2, "add-loan", "2026-L-9");
  const DONATION = draft(3, "add-donation", "Invented family gift");
  const DRAFTS = { "GET /api/wizard-drafts": [200, { drafts: [ITEM, LOAN, DONATION] }] as Reply };

  it.each([
    [`/sites/${SITE_1}`, "Catalog an item: Shrimp boats"],
    ["/loans", "Lend an item: 2026-L-9"],
    ["/accessions", "Log a donation: Invented family gift"],
  ])("%s shows its own and no other, quietly", async (path, name) => {
    server(DRAFTS);
    renderAt(path);
    const list = await screen.findByRole("list", { name: "Pick up where you left off" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByRole("link", { name })).toBeTruthy();
    // Never a pop-up, and nothing taken from what the person was doing.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(list.contains(document.activeElement)).toBe(false);
  });

  it.each(["/intakes", "/deaccessions", "/people", `/sites/${SITE_1}/authorities`])(
    "%s has no box when none of them is its own",
    async (path) => {
      const sent = server(DRAFTS);
      renderAt(path);
      await waitFor(() => {
        expect(sent.some((s) => s.path === "/api/wizard-drafts")).toBe(true);
        expect(started().length).toBeGreaterThan(0);
      });
      expect(screen.queryByText("Pick up where you left off")).toBeNull();
    },
  );

  it("says nothing when the list can't be read", async () => {
    server({ "GET /api/wizard-drafts": [500, { error: "broken" }] });
    renderAt("/loans");
    await screen.findByRole("link", { name: "Lend an item" });
    expect(screen.queryByText("Pick up where you left off")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens one where it was left, and deletes one, which leaves the screen", async () => {
    const user = userEvent.setup();
    let gone = false;
    const sent = server({
      "GET /api/wizard-drafts": () => [200, { drafts: gone ? [] : [LOAN] }],
      [`DELETE /api/wizard-drafts/${LOAN.id}?version=3`]: () => {
        gone = true;
        return [200, {}];
      },
    });
    renderAt("/loans");
    const link = await screen.findByRole("link", { name: "Lend an item: 2026-L-9" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/wizards/add-loan?draft=${LOAN.id}`);
    await user.click(screen.getByRole("button", { name: "Delete the unfinished wizard 2026-L-9" }));
    await waitFor(() => {
      expect(screen.queryByText("Pick up where you left off")).toBeNull();
    });
    expect(sent.find((s) => s.method === "DELETE")?.headers["x-oculus-site"]).toBe(SITE_1);
  });

  it("gathers them from every site of the person's on an organization's screen", async () => {
    server({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/wizard-drafts": (s) => [
        200,
        { drafts: s.headers["x-oculus-site"] === SITE_2 ? [LOAN] : [] },
      ],
    });
    renderAt("/loans");
    const link = await screen.findByRole("link", { name: "Lend an item: 2026-L-9" });
    expect(link.getAttribute("href")).toContain(`/sites/${SITE_2}/wizards/add-loan?draft=`);
  });

  it("shows on an item's page only the ones about that item", async () => {
    const other = draft(4, "move-objects", "Moving another");
    const mine = draft(5, "move-objects", "Moving this");
    const contents = (d: typeof mine, recordId: string): Reply => [
      200,
      {
        draft: {
          ...d,
          contents: {
            step: "where",
            notSure: [],
            answers: { moving: [{ kind: "item", recordId, title: "x" }] },
          },
        },
      },
    ];
    server({
      "GET /api/wizard-drafts": [200, { drafts: [other, mine, ITEM] }],
      [`GET /api/wizard-drafts/${other.id}`]: contents(other, SITE_2),
      [`GET /api/wizard-drafts/${mine.id}`]: contents(mine, RECORD_ID),
    });
    renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const list = await screen.findByRole("list", { name: "Pick up where you left off" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText(/Moving this/)).toBeTruthy();
    expect(namesRecord({ items: [{ recordId: RECORD_ID }] }, RECORD_ID)).toBe(true);
    expect(namesRecord({ records: "no", items: [null, 3] }, RECORD_ID)).toBe(false);
  });

  it("makes the Wizards page a drafts list, with nothing to start", async () => {
    server(DRAFTS);
    renderAt(`/sites/${SITE_1}/wizards`);
    const list = await screen.findByRole("list", { name: "Unfinished wizards" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByRole("button", { name: /^Delete the unfinished/ })).toHaveLength(3);
    expect(screen.queryByText("Start one")).toBeNull();
    expect(started()).toEqual([]);
  });

  it("is in Spanish too", async () => {
    await loadAdminCatalog("es");
    server({
      ...DRAFTS,
      "GET /api/me": [200, { ...me([A1]), language: "es", draftLanguages: true }],
    });
    renderAt("/loans");
    expect(await screen.findByRole("list", { name: "Continúe donde lo dejó" })).toBeTruthy();
  });
});
