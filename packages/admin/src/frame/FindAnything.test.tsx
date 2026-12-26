// @vitest-environment jsdom
// The one search (T-204g): pages, records and boxes as the person types, by
// keyboard, and nothing the server refuses.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { findPlaces } from "./FindAnything";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const SITE = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const record = (n: number, title: string, kind: string) => ({
  recordId: `00000000-0000-4000-8000-0000000000c${String(n)}`,
  title,
  kind,
  recordTypeKey: null,
  siteId: SITE_1,
  state: "published",
  version: 1,
  updatedAt: "2026-12-20T10:00:00.000Z",
});
const location = (id: string, name: string, more: object = {}) => ({
  location: { id, kind: "storage" as const, name, ...more },
  version: 1,
});
const STORAGE = {
  levels: { levels: ["Room", "Shelf", "Box"] },
  levelsVersion: 1,
  locations: [
    location("room", "Invented vault"),
    location("box1", "Depot box 1", { container: true, parentId: "room", barcode: "0042" }),
  ],
  profiles: [],
};

function open(extra: Parameters<typeof fakeServer>[0] = {}, path = `/sites/${SITE_1}/collections`) {
  const sent = fakeServer({
    "GET /api/me": [200, { ...me([SITE]), systemAdmin: true }],
    "GET /api/working-site": [
      200,
      { createKinds: ["object"], review: true, design: true, view: true },
    ],
    "GET /api/storage": [200, STORAGE],
    "GET /api/records?q=depot&limit=25": [
      200,
      {
        records: [
          record(1, "Invented <b>depot</b> photograph", "object"),
          record(2, "Invented Depot Company", "agent"),
        ],
        next: null,
      },
    ],
    ...extra,
  });
  return { sent, ...renderAt(path) };
}
const box = () => screen.findByRole("searchbox", { name: "Search everything" });

describe("the one search", () => {
  it("finds items, people and boxes together, names as text, asking once typing rests", async () => {
    const { sent, container } = open();
    await screen.findByRole("link", { name: "Storage and care" });
    await userEvent.type(await box(), "depot");
    const items = await screen.findByRole("list", { name: "Items" });
    expect(within(items).getByRole("link").textContent).toBe(
      "Invented <b>depot</b> photographObject",
    );
    expect(
      within(screen.getByRole("list", { name: "People, places and events" }))
        .getByRole("link")
        .getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/00000000-0000-4000-8000-0000000000c2`);
    const places = screen.getByRole("list", { name: "Boxes and shelves" });
    expect(within(places).getByRole("link").getAttribute("href")).toBe("/storage/locations/box1");
    expect(within(places).getByRole("link").textContent).toBe("Depot box 1Invented vault");
    expect(container.querySelector("b")).toBeNull();
    expect(sent.filter((s) => s.path.startsWith("/api/records?q="))).toHaveLength(1);
  });

  it("opens a page with Enter, moves with the arrows, and clears with Escape", async () => {
    const { router } = open();
    await screen.findByRole("link", { name: "Storage and care" });
    const input = await box();
    await userEvent.type(input, "backups");
    expect(
      within(screen.getByRole("list", { name: "Pages" }))
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["BackupsSettings"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/backups");
    });
    expect((input as HTMLInputElement).value).toBe("");
    await userEvent.type(input, "depot");
    await screen.findByRole("list", { name: "Items" });
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toContain("photograph");
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard("{Escape}");
    expect((input as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("list", { name: "Items" })).toBeNull();
  });

  it("opens the item list on the same words, even from the list itself", async () => {
    const { router } = open({}, `/sites/${SITE_1}`);
    await screen.findByRole("link", { name: "Storage and care" });
    await userEvent.type(await box(), "depot");
    await userEvent.click(
      await screen.findByRole("link", { name: "See every record with “depot”" }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/Search this site's records/).value).toBe(
        "depot",
      );
    });
    expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
  });

  it("finds only pages where the server lets the person see no records or storage", async () => {
    const { sent } = open({
      "GET /api/working-site": [
        200,
        { createKinds: [], review: false, design: false, view: false },
      ],
      "GET /api/storage": [403, { error: "not_permitted" }],
    });
    await screen.findByRole("button", { name: "Account: Ada Invented" });
    await userEvent.type(await box(), "depot");
    expect(await screen.findByText("Nothing found.")).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/records?q="))).toBe(false);
  });
});

describe("the site's public pages in the search", () => {
  const PAGES = {
    version: 3,
    pages: {
      pages: [
        { id: "p1", title: "Visit the <b>depot</b>", address: "/visit", blocks: [] },
        { id: "p2", title: "About us", address: "/about", blocks: [] },
      ],
    },
  };

  it("are found by those who may edit them, labelled, and open in the editor", async () => {
    const { container } = open({
      [`GET /api/sites/${SITE_1}/pages`]: [200, PAGES],
      [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, pages: null } }],
    });
    await screen.findByRole("link", { name: "Design" });
    await userEvent.type(await box(), "depot");
    const list = await screen.findByRole("list", { name: "Public site pages" });
    const link = within(list).getByRole("link");
    expect(link.textContent).toBe("Visit the <b>depot</b>Public page");
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/design/pages/p1`);
    expect(container.querySelector("b")).toBeNull();
  });

  it("are found while still a draft too, and say so", async () => {
    const plans = { id: "p3", title: "Depot plans", address: "/plans", blocks: [] };
    open({
      [`GET /api/sites/${SITE_1}/pages`]: [200, PAGES],
      [`GET /api/sites/${SITE_1}/design`]: [
        200,
        {
          draft: {
            theme: null,
            pages: {
              pages: { pages: [...PAGES.pages.pages, plans] },
              version: 1,
              basedOn: 3,
              changedAt: "2026-12-20T10:00:00.000Z",
            },
          },
        },
      ],
    });
    await screen.findByRole("link", { name: "Design" });
    await userEvent.type(await box(), "depot");
    const list = await screen.findByRole("list", { name: "Public site pages" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Visit the <b>depot</b>Public page", "Depot plansPublic page, still a draft"]);
  });

  it("aren't asked for by anyone else", async () => {
    const { sent } = open({
      "GET /api/working-site": [
        200,
        { createKinds: ["object"], review: false, design: false, view: true },
      ],
      [`GET /api/sites/${SITE_1}/pages`]: [200, PAGES],
    });
    await screen.findByRole("link", { name: "Storage and care" });
    await userEvent.type(await box(), "depot");
    await screen.findByRole("list", { name: "Items" });
    expect(screen.queryByRole("list", { name: "Public site pages" })).toBeNull();
    expect(sent.some((s) => s.path === `/api/sites/${SITE_1}/pages`)).toBe(false);
  });
});

describe("findPlaces", () => {
  it("takes every word, in the name, type, number or barcode", () => {
    const names = (query: string) => findPlaces(STORAGE, query).map((p) => p.label);
    expect(names("box depot")).toEqual(["Depot box 1"]);
    expect(names("0042")).toEqual(["Depot box 1"]);
    expect(names("vault 9")).toEqual([]);
    expect(findPlaces(undefined, "box")).toEqual([]);
  });
});
