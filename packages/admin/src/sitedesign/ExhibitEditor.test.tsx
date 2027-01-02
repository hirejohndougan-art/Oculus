// @vitest-environment jsdom
// An exhibit's own workspace in Design (T-207d): the list it is opened from,
// making one and taking one off, and its Overview, Pages, Header and Menus.
// Every name is invented.
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { without, type Exhibit } from "./exhibits";
import { pagesStore, type WholePages } from "./pages.fixtures";
import type { SiteMenus } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const page = (n: number, title: string, address: string) => ({
  id: id(n),
  title,
  address,
  blocks: [],
});
const to = (n: number, label: string) => ({ label, link: { type: "page", pageId: id(n) } });
const DEPOT = page(1, "The depot", "/depot");
const ARRIVAL = page(2, "Arrival", "/depot/arrival");
const MOVING = page(3, "Moving day", "/depot/moving-day");
const VISIT = page(4, "Visit", "/visit");
const PAGES = [DEPOT, ARRIVAL, MOVING, VISIT];
const RAILS = {
  id: id(90),
  title: "Saving the depot",
  coverPageId: id(1),
  pageIds: [id(2), id(3)],
  header: { blocks: [] },
  menu: [to(1, "Start"), to(2, "Arrival"), to(3, "Moving day")],
  more: [{ id: "mabcdefgh123", name: "Rail links", items: [to(3, "The move")] }],
};
const HOME = { label: "Home", link: { type: "home" } };
const SITE_MENUS = { main: [HOME, { label: "Explore", children: [] }], footer: [] };

function serve(
  path = `/${RAILS.id}/overview`,
  live: WholePages = { pages: PAGES, exhibits: [RAILS] },
  more: Parameters<typeof fakeServer>[0] = {},
  publicOrigin: string | null = null,
) {
  const store = pagesStore(SITE_1, live);
  let menus: { menus: SiteMenus; version: number } | undefined;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
          publicOrigin,
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...store.routes,
    [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: SITE_MENUS, version: 1 }],
    [`GET /api/sites/${SITE_1}/design`]: (): Reply => [
      200,
      {
        draft: {
          theme: null,
          pages: store.draftView(),
          ...(menus === undefined ? {} : { menus }),
        },
      },
    ],
    // An earlier version of its header (T-209b): in its draft, as the server puts it there.
    [`GET /api/sites/${SITE_1}/header-versions?exhibit=${RAILS.id}`]: [
      200,
      {
        versions: [2, 1].map((version) => ({
          version,
          publishedByName: "Ada Example",
          publishedAt: "2026-12-01T10:00:00.000Z",
          live: version === 2,
        })),
        total: 2,
      },
    ],
    [`POST /api/sites/${SITE_1}/header-versions/1/restore`]: (request): Reply => {
      const save = store.routes[`PUT /api/sites/${SITE_1}/design/pages`];
      if (typeof save === "function")
        save({
          ...request,
          body: {
            exhibits: [{ ...RAILS, header: { blocks: [], back: "To the museum" } }],
            versions: { [RAILS.id]: 1 },
          },
        });
      return [200, { leftOut: 0 }];
    },
    [`PUT /api/sites/${SITE_1}/design/menus`]: (request): Reply => {
      menus = { menus: request.body as SiteMenus, version: (menus?.version ?? 0) + 1 };
      return [200, { menus }];
    },
    ...more,
  });
  const { router } = renderAt(`/sites/${SITE_1}/design/exhibits${path}`);
  const put = (what = "pages") =>
    sent.filter((s) => s.method === "PUT" && s.path.endsWith(`/design/${what}`));
  const kept = () => store.whole().exhibits.find((e) => e.id === RAILS.id) as unknown as Exhibit;
  return { store, sent, put, kept, router };
}

/** Long enough for what saves by itself. */
const LATER = { timeout: 4000 };
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const type = (name: RegExp, words: string) =>
  userEvent.type(screen.getByRole("textbox", { name }), words);

describe("signs and display cases (T-207r)", () => {
  it("shows a code for the exhibit and each page by its lasting address, and prints one or all", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    window.print = print;
    serve(undefined, undefined, {}, "https://archives.example.org");
    const sign = await screen.findByRole("img", { name: "QR code for Saving the depot" });
    expect(sign.querySelector("path")?.getAttribute("d")).toMatch(/^M/);
    expect(screen.getByText(`https://archives.example.org/r/${RAILS.id}`)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /QR code for/ }));
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    // Its main page has the exhibit's own code.
    expect(names).toEqual(["The whole exhibit: Saving the depot", "Arrival", "Moving day"]);
    await userEvent.click(screen.getByRole("option", { name: "Moving day" }));
    expect(screen.getByText(`https://archives.example.org/r/${id(3)}`)).toBeTruthy();

    const words = screen.getByRole("textbox", { name: "Words under the code" });
    await userEvent.clear(words);
    await userEvent.type(words, "Scan me");
    await press("Print it");
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Scan me")).toHaveLength(1);
    window.dispatchEvent(new Event("afterprint"));
    await waitFor(() => {
      expect(screen.queryByText("Scan me")).toBeNull();
    });
    await press("Print all 3");
    expect(print).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("Scan me")).toHaveLength(3);
  });

  it("says so when the site has no public address", async () => {
    serve();
    expect(await screen.findByText(/^This site has no public address yet, so/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Print it" })).toBeNull();
  });
});

describe("the touch screen in the museum (T-207q)", () => {
  it("says it waits for publishing, and keeps how long it waits before going back", async () => {
    const { kept, put } = serve();
    expect(
      await screen.findByText("The full link shows here once the site has a public address."),
    ).toBeTruthy();
    const list = screen.getByRole("button", { name: /Go back to the start after/ });
    expect(list.textContent).toContain("2 minutes");
    await userEvent.click(list);
    await userEvent.click(await screen.findByRole("option", { name: "5 minutes" }));
    await waitFor(() => {
      expect(kept().touchMinutes).toBe(5);
    }, LATER);
    // Everything else of the exhibit stays as it was.
    expect(without(kept(), "touchMinutes")).toEqual(RAILS);
    expect(put()).toHaveLength(1);
  });

  it("gives the end of the address and the whole link to copy, and says when it works (S-2960)", async () => {
    const user = userEvent.setup();
    serve(undefined, undefined, {}, "https://archives.example.org");
    const link = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Full link to open on the tablet",
    });
    expect(link.value).toBe("https://archives.example.org/depot/touch");
    const end = screen.getByRole<HTMLInputElement>("textbox", { name: /What to add to the end/ });
    expect([end.value, end.readOnly, link.readOnly]).toEqual(["/touch", true, true]);
    const [first, second] = screen.getAllByRole("button", { name: /^Copy: / });
    if (first === undefined || second === undefined) throw new Error("No Copy buttons.");
    await user.click(first);
    expect(await navigator.clipboard.readText()).toBe("/touch");
    await user.click(second);
    expect(await navigator.clipboard.readText()).toBe(link.value);
    await waitFor(() => {
      expect(second.textContent).toBe("Copied");
    });
    expect(screen.getByRole("link", { name: "See the touch screen" }).getAttribute("href")).toBe(
      link.value,
    );
    cleanup();
    vi.unstubAllGlobals();
    // Not published: the link is there to set up with, and says it doesn't work yet.
    const later = serve("", undefined, {}, "https://archives.example.org");
    await screen.findByText("3 pages, always on view");
    await press("Move to past: Saving the depot");
    await press("Move it to past exhibits");
    await screen.findByText(/is in Past exhibits/);
    await later.router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/overview`);
    expect(await screen.findByText("The link works once the exhibit is published.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See the touch screen" })).toBeNull();
  });
});

describe("the Exhibits list (T-088i2, T-207d)", () => {
  it("opens each in its own workspace, with tabs of its own", async () => {
    const { router } = serve("");
    expect(await screen.findByText("3 pages, always on view")).toBeTruthy();
    // It opens in the builder, on its opening page (S-3240); its tabs keep their addresses.
    await userEvent.click(screen.getByRole("link", { name: "Saving the depot" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/sites/${SITE_1}/design/pages/${RAILS.coverPageId}/builder`,
      );
    });
    await act(() => router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/overview`));
    expect(await screen.findByRole("heading", { level: 1, name: "Saving the depot" })).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "This exhibit" });
    expect(
      within(tabs)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Overview",
      "Pages",
      "Header",
      "Menus",
      "Colors and fonts",
      "Card",
      "Who can edit",
      "Publish",
    ]);
  });

  it("takes one off and leaves its pages to the site, when that is asked for", async () => {
    const { put, store } = serve("");
    await screen.findByText("3 pages, always on view");
    await press("Delete: Saving the depot");
    const asks = await screen.findByRole("group", { name: "Move Saving the depot to the Trash?" });
    await userEvent.click(within(asks).getByRole("checkbox", { name: "Its 3 pages go too" }));
    expect(within(asks).getByText(/The exhibit itself comes off once you publish/)).toBeTruthy();
    expect(put()).toHaveLength(0);
    await press("Delete it");
    await waitFor(() => {
      expect(store.whole().exhibits).toEqual([]);
    });
    expect(store.whole().pages.map((p) => (p as typeof DEPOT).id)).toEqual(PAGES.map((p) => p.id));
    expect(await screen.findByRole("region", { name: "Coming off the site" })).toBeTruthy();
  });
});

describe("Drafts, Past exhibits and the Trash (S-2940)", () => {
  const tab = (name: string) => userEvent.click(screen.getByRole("link", { name }));
  const names = () =>
    screen.queryAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
  const sentTo = (sent: ReturnType<typeof serve>["sent"], end: string) =>
    sent.filter((s) => s.method !== "GET" && s.path.endsWith(end));

  it("moves one to Past exhibits after asking, and back on the site", async () => {
    const { sent, store } = serve("");
    await screen.findByText("3 pages, always on view");
    await press("Move to past: Saving the depot");
    const asks = await screen.findByRole("group", {
      name: "Move Saving the depot to Past exhibits?",
    });
    expect(within(asks).getByText(/says the exhibit has closed/)).toBeTruthy();
    // Nothing until it is said again; and it can be left.
    expect(sentTo(sent, "/past")).toHaveLength(0);
    await press("Leave it as it is");
    expect(screen.queryByRole("group", { name: /Past exhibits\?/ })).toBeNull();
    await press("Move to past: Saving the depot");
    await press("Move it to past exhibits");
    await screen.findByText("Saving the depot is in Past exhibits. Visitors no longer see it.");
    expect(sentTo(sent, "/past")[0]).toMatchObject({ body: {} });
    expect(await screen.findByText("No exhibits are on the site right now.")).toBeTruthy();
    expect(store.live().map((p) => p.id)).not.toContain(RAILS.id);

    await tab("Past exhibits (1)");
    expect(await screen.findByText(/^Moved here .*, 3 pages$/)).toBeTruthy();
    await press("Put back on the site: Saving the depot");
    await screen.findByText("Visitors see it again now, as it is here.");
    await press("Put it back");
    await screen.findByText("Saving the depot is on the site again.");
    expect(store.live().map((p) => p.id)).toContain(RAILS.id);
    await screen.findByRole("link", { name: "On the site (1)" });
  });

  it("shows the accessibility check's warnings before one goes back on the site", async () => {
    const { sent, store } = serve("");
    await screen.findByText("3 pages, always on view");
    await press("Move to past: Saving the depot");
    await press("Move it to past exhibits");
    await tab("Past exhibits (1)");
    await userEvent.click(
      await screen.findByRole("button", { name: "Put back on the site: Saving the depot" }),
    );
    store.refusals.push([
      409,
      {
        error: "confirmation_required",
        issues: [
          {
            path: ["confirm", "vague_link", "a"],
            code: "needs_confirmation",
            message: "A link says only Click here.",
          },
        ],
      },
    ]);
    await press("Put it back");
    await screen.findByText("A link says only Click here.");
    await press("Put it back anyway");
    await screen.findByText("Saving the depot is on the site again.");
    expect(sentTo(sent, "/put-back").at(-1)?.body).toEqual({
      confirm: [{ code: "vague_link", key: "a" }],
    });
  });

  it("deletes one to the Trash with the day it is erased, puts it back, and erases it only once asked", async () => {
    const { sent, store } = serve("");
    await screen.findByText("3 pages, always on view");
    await press("Delete: Saving the depot");
    await press("Delete it");
    await screen.findByText("Saving the depot was deleted.");
    await tab("Trash (1)");
    expect(
      await screen.findByText(/^Deleted .* Erased for good on January 1\d, 2199, in/),
    ).toBeTruthy();
    // It can't be opened from here.
    expect(screen.queryByRole("link", { name: "Saving the depot" })).toBeNull();
    await press("Put back: Saving the depot");
    await screen.findByText(/Saving the depot is out of the Trash/);
    expect(await screen.findByText("The Trash is empty.")).toBeTruthy();

    await tab("Drafts (1)");
    await screen.findByText(/^Last saved .*, 3 pages so far$/);
    expect(names()).toEqual(["Saving the depot"]);
    await press("Delete: Saving the depot");
    await press("Delete it");
    await screen.findByText("There are no drafts.");
    await tab("Trash (1)");
    await userEvent.click(
      await screen.findByRole("button", { name: "Delete forever now: Saving the depot" }),
    );
    await screen.findByText(/can't be brought back after this/);
    expect(store.whole().exhibits).toHaveLength(1);
    await press("Erase it for good");
    await screen.findByText("Saving the depot was erased for good.");
    expect(store.whole().exhibits).toEqual([]);
    expect(sent.filter((s) => s.method === "DELETE").map((s) => s.path)).toEqual([
      `/api/sites/${SITE_1}/exhibits/${RAILS.id}`,
    ]);
  });

  it("says so when the list can't be read again after a move, rather than show an old one", async () => {
    serve("");
    await screen.findByText("3 pages, always on view");
    await press("Delete: Saving the depot");
    await press("Delete it");
    await tab("Trash (1)");
    await press("Delete forever now: Saving the depot");
    expect(screen.queryByText(/may be out of date/)).toBeNull();
    // As when too much was read in the last minute: only the re-read is refused.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (...[input, init]: Parameters<typeof fetch>) => {
      const url = input instanceof Request ? input.url : String(input);
      return url.includes('/pages?')
        ? Promise.resolve(Response.json({ error: "rate_limited" }, { status: 429 }))
        : real(input, init);
    });
    await press("Erase it for good");
    await screen.findByText("Saving the depot was erased for good.");
    expect(await screen.findByText(/may be out of date. Too many tries/)).toBeTruthy();
  });

  it("opens a past one as visitors saw it, by a link made for a day", async () => {
    const replace = vi.fn();
    const close = vi.fn();
    vi.stubGlobal("open", () => ({ opener: {}, location: { replace }, close }));
    const at = `POST /api/sites/${SITE_1}/exhibits/${RAILS.id}/preview`;
    const asked = vi.fn();
    serve(
      "",
      undefined,
      {
        [at]: (request): Reply => {
          asked(request.body);
          return [201, { preview: {}, path: "/preview/secret-words" }];
        },
      },
      "https://archives.example.org",
    );
    await screen.findByText("3 pages, always on view");
    await press("Move to past: Saving the depot");
    await press("Move it to past exhibits");
    await tab("Past exhibits (1)");
    await userEvent.click(
      await screen.findByRole("button", { name: /^Look through it: Saving the depot/ }),
    );
    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("https://archives.example.org/preview/secret-words");
    });
    expect(asked).toHaveBeenCalledWith({ days: 1 });
    expect(close).not.toHaveBeenCalled();
  });
});

describe("an exhibit's Overview (T-207d)", () => {
  it("saves its words and days, and nothing else of it changes", async () => {
    const { put, kept } = serve();
    await screen.findByRole("heading", { level: 2, name: "Name and description" });
    await type(/Description/, "How it was saved.");
    await press("On view from: No day set. Choose a day");
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Year" }), "2026");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Month" }), "March");
    await userEvent.click(screen.getByRole("button", { name: /^Sunday, March 1, 2026/ }));
    // Nothing to press: it saves by itself, and says when (S-2950).
    expect(await screen.findByText(/^Saved by itself, /, {}, LATER)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    const next = { ...RAILS, summary: "How it was saved.", opensOn: "2026-03-01" };
    const first = put().at(-1)?.body as { exhibits: object[]; versions: object };
    expect(first.exhibits).toEqual([next]);
    const saves = put().length;
    expect(first.versions).toEqual({ [RAILS.id]: saves });
    // Saved again from here: at the version it has now, a summary emptied left out.
    await userEvent.clear(screen.getByRole("textbox", { name: /Description/ }));
    await waitFor(() => {
      expect(kept()).toEqual({ ...RAILS, opensOn: "2026-03-01" });
    }, LATER);
    expect((put().at(-1)?.body as { versions: object }).versions).toEqual({
      [RAILS.id]: saves + 1,
    });
  });

  it("shows the server's reasons by the field, and never writes over someone else's change", async () => {
    const { store, put, kept } = serve();
    await screen.findByRole("heading", { level: 2, name: "Name and description" });
    store.refusals.push(
      [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["pages", "exhibits", 0, "title"],
              code: "duplicate_title",
              message: "Another exhibit has this title.",
            },
          ],
        },
      ],
      [412, { error: "version_conflict" }],
    );
    const title = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    await userEvent.type(title(), "!");
    const why = await screen.findAllByText("Another exhibit has this title.", {}, LATER);
    expect(why.length).toBeGreaterThan(0);
    expect(screen.getByText("Not saved yet: see why below.")).toBeTruthy();
    await userEvent.type(title(), "!");
    const load = await screen.findByRole("button", { name: /Load their version/ }, LATER);
    const tries = put().length;
    await press(load.textContent);
    await waitFor(() => {
      expect(title().value).toBe("Saving the depot");
    });
    // What was refused isn't sent again over theirs.
    expect(put()).toHaveLength(tries);
    expect(kept().title).toBe("Saving the depot");
  });

  it("waits for a name before it saves, and saves what is left waiting on the way out (S-2950)", async () => {
    const { put, kept, router } = serve();
    const title = await screen.findByRole("textbox", { name: "Name" });
    await userEvent.clear(title);
    expect(screen.getByText("Not saved yet: a box here needs filling in.")).toBeTruthy();
    expect(put()).toHaveLength(0);
    await userEvent.type(title, "Rails");
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/menus`);
    await waitFor(() => {
      expect(kept().title).toBe("Rails");
    });
  });

  it("says where a link in the site's menu is made, and makes none itself (S-2960)", async () => {
    const { sent, router } = serve();
    const note = await screen.findByRole("region", { name: "Want it in the main menu?" });
    expect(within(note).getAllByRole("button")).toHaveLength(1);
    await press("Go to the main menu editor");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/design/menus`);
    });
    expect(sent.filter((s) => s.method !== "GET")).toEqual([]);
  });

  it("takes its days off again, and never lets it close before it opens (S-2960)", async () => {
    const dated = { ...RAILS, opensOn: "2027-03-10", closesOn: "2027-03-20" };
    const { kept } = serve(undefined, { pages: PAGES, exhibits: [dated] });
    await userEvent.click(
      await screen.findByRole("button", { name: "On view until: March 20, 2027. Choose a day" }),
    );
    const day = (n: number) =>
      screen.getByRole("button", { name: new RegExp(`, March ${String(n)}, 2027`) });
    expect(day(9).getAttribute("aria-disabled")).toBe("true");
    expect(day(20).closest("td")?.getAttribute("aria-selected")).toBe("true");
    // By the keyboard, from the day chosen.
    await userEvent.keyboard("{ArrowRight}{Enter}");
    const until = screen.getByRole("button", {
      name: "On view until: March 21, 2027. Choose a day",
    });
    expect(document.activeElement).toBe(until);
    await press(/^On view from: March 10, 2027/);
    await press("Take this day off");
    await waitFor(() => {
      expect(kept()).toEqual({ ...RAILS, closesOn: "2027-03-21" });
    }, LATER);
  });

  it("says so when there is no such exhibit, or tab", async () => {
    serve(`/${id(77)}/overview`);
    expect(await screen.findByText(/This exhibit isn't here/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    serve(`/${VISIT.id}/overview`);
    expect(await screen.findByText(/This exhibit isn't here/)).toBeTruthy();
  });
});

describe("an exhibit's Pages (T-207d)", () => {
  it("lists only its own, in order, and moves them", async () => {
    const { kept } = serve(`/${RAILS.id}/pages`);
    const list = await screen.findByRole("list", { name: "Other pages, in order" });
    await within(list).findByText("Arrival");
    expect(screen.queryByText("Visit")).toBeNull();
    await press("Move up: Moving day");
    await press("Save pages");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(kept()).toEqual({ ...RAILS, pageIds: [id(3), id(2)] });
  });

  it("makes a new page under the main one, with a link in its menu", async () => {
    const { put } = serve(`/${RAILS.id}/pages`);
    await screen.findByText("Arrival");
    await type(/Title of a new page/, "Arrival");
    await press("Add a new page");
    await press("Save pages");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    const body = put()[0]?.body as { pages: (typeof DEPOT)[]; exhibits: Exhibit[] };
    const made = body.pages[0];
    // Its name is taken there already: a number after it.
    expect([made?.title, made?.address]).toEqual(["Arrival", "/depot/arrival-2"]);
    expect(body.exhibits[0]?.pageIds).toEqual([id(2), id(3), made?.id]);
    expect(body.exhibits[0]?.menu?.at(-1)).toEqual({
      label: "Arrival",
      link: { type: "page", pageId: made?.id },
    });
  });

  it("keeps a page added while a save is on its way, for the next one (S-1456)", async () => {
    const { put } = serve(`/${RAILS.id}/pages`);
    await screen.findByText("Arrival");
    const answer = globalThis.fetch;
    let arrive: () => void = () => undefined;
    const slow = new Promise<void>((done) => {
      arrive = done;
    });
    vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
      const reply = await answer(...asked);
      if (asked[1]?.method === "PUT") await slow;
      return reply;
    });
    await type(/Title of a new page/, "Water tower");
    await press("Add a new page");
    await press("Save pages");
    await type(/Title of a new page/, "Section house");
    await press("Add a new page");
    arrive();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save pages" });
    await waitFor(() => {
      expect(save.disabled).toBe(false);
    });
    expect(screen.queryByText("Saved in the exhibit's draft. Publish it to show it.")).toBeNull();
    await press("Save pages");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(
      put().map((s) => (s.body as { pages: (typeof DEPOT)[] }).pages.map((p) => p.title)),
    ).toEqual([["Water tower"], ["Section house"]]);
  });

  it("puts in one the site has, and makes another the main page", async () => {
    const { kept } = serve(`/${RAILS.id}/pages`);
    await screen.findByText("Arrival");
    await userEvent.click(screen.getByRole("combobox", { name: /Or a page the site has/ }));
    // Neither the main page nor those in it are offered.
    await screen.findByRole("option", { name: "Visit (/visit)" });
    expect(screen.queryByRole("option", { name: "Arrival (/depot/arrival)" })).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: "Visit (/visit)" }));
    await press("Put it in the exhibit");
    await userEvent.click(screen.getByRole("combobox", { name: /Use another page/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Arrival (/depot/arrival)" }));
    await press("Save pages");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(kept()).toMatchObject({ coverPageId: id(2), pageIds: [id(1), id(3), id(4)] });
    expect(kept().menu?.at(-1)).toEqual(to(4, "Visit"));
  });

  it("takes one out of it and its menus in one save, deleting the page only when asked", async () => {
    const { put, kept } = serve(`/${RAILS.id}/pages`);
    await screen.findByText("Arrival");
    // Asked first (S-3180): Cancel leaves it where it was.
    await press("Remove Arrival");
    const ask = await screen.findByRole("region", { name: "Remove Arrival from this exhibit?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Remove Arrival" })).toBeTruthy();
    expect(screen.queryByText(/comes out of this exhibit/)).toBeNull();
    await press("Remove Arrival");
    await press("Remove it");
    await press("Remove Moving day");
    await userEvent.click(screen.getByRole("checkbox", { name: "Delete the page too" }));
    expect(screen.getByRole("region", { name: "Delete Moving day?" })).toBeTruthy();
    await press("Delete it");
    const out = await screen.findByRole("group", { name: "Moving day" });
    expect(within(out).getByText("Moving day will be deleted when you save.")).toBeTruthy();
    await press("Save pages");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(put()[0]?.body).toMatchObject({
      remove: [id(3)],
      versions: { [RAILS.id]: 1, [id(3)]: 1 },
    });
    expect(kept()).toEqual({
      ...RAILS,
      pageIds: [],
      menu: [to(1, "Start")],
      more: [{ ...RAILS.more[0], items: [] }],
    });
  });
});

describe("an exhibit's Header and Menus (T-207d)", () => {
  it("keeps its menu and the link back, which can be reworded but not taken out", async () => {
    const { kept } = serve(`/${RAILS.id}/header`);
    const list = await screen.findByRole("list", { name: "Header elements" });
    expect(within(list).getByText("The exhibit's menu")).toBeTruthy();
    expect(within(list).getByText("Logo and exhibit name")).toBeTruthy();
    expect(within(list).getByText("Link back to the main site")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Logo and exhibit name" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove The exhibit's menu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove Link back to the main site" })).toBeNull();
    await userEvent.type(
      within(list).getByRole("textbox", { name: /Words: Link back/ }),
      "Back to the archive",
    );
    // Its own secondary menu is offered; the footer is the site's.
    await press("Menu: Rail links");
    expect(screen.getByRole("link", { name: "Edit it on the main site" })).toBeTruthy();
    await press("Save header");
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    const { header, ...rest } = kept();
    expect({ ...rest, header: RAILS.header }).toEqual(RAILS);
    const words = JSON.stringify(header?.blueprint);
    expect(words).toContain('"widgetType":"site-link","settings":{"label":"Back to the archive"}');
    expect(words).toContain('"menu":"main"');
    expect(words).toContain(`"menu":"${RAILS.more[0]?.id ?? ""}"`);
  });

  it("keeps a menu change made while the one before it is being saved, though Menus is left (S-1940)", async () => {
    const { kept, put, router } = serve(`/${RAILS.id}/menus`);
    const waiting: (() => void)[] = [];
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      if (args[1]?.method === "PUT") {
        await new Promise<void>((done) => {
          waiting.push(done);
        });
      }
      return plain(...args);
    });
    await userEvent.click(await screen.findByRole("button", { name: "Edit Arrival" }));
    await type(/Name in the menu/, "s");
    await waitFor(() => {
      expect(waiting).toHaveLength(1);
    }, LATER);
    await type(/Name in the menu/, "!");
    await router.navigate(`/sites/${SITE_1}/design/exhibits/${RAILS.id}/pages`);
    await waitFor(() => {
      expect(screen.queryByRole("textbox", { name: /Name in the menu/ })).toBeNull();
    });
    waiting[0]?.();
    await waitFor(() => {
      expect(waiting).toHaveLength(2);
    }, LATER);
    waiting[1]?.();
    await waitFor(() => {
      expect(kept().menu?.map((item) => item.label)).toContain("Arrivals!");
    }, LATER);
    expect(put()).toHaveLength(2);
  });

  it("edits its own menus by the site's rules, with no footer menu", async () => {
    const { kept, store } = serve(`/${RAILS.id}/menus`);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Start" }));
    expect(screen.queryByRole("button", { name: /^Footer menu/ })).toBeNull();
    store.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["pages", "exhibits", 0, "menu", 0, "label"],
            code: "too_long",
            message: "That label is too long.",
          },
        ],
      },
    ]);
    await userEvent.type(screen.getByRole("textbox", { name: /Name in the menu/ }), " here");
    // Saved by itself; refused, it says why by the item.
    const again = await screen.findByRole(
      "button",
      { name: "Try saving again" },
      { timeout: 4000 },
    );
    const start = screen.getByRole("button", { name: "Move Start here" }).closest("li");
    expect(start?.textContent).toContain("That label is too long.");
    await userEvent.click(again);
    await screen.findByText("Saved in the exhibit's draft. Publish it to show it.");
    expect(kept()).toEqual({
      ...RAILS,
      menu: [to(1, "Start here"), ...RAILS.menu.slice(1)],
    });
  });

  it("brings back an earlier version of its header into its own draft (T-209b)", async () => {
    const { sent, kept } = serve(`/${RAILS.id}/header`);
    await userEvent.click(await screen.findByRole("button", { name: "Bring back as a draft" }));
    await press("Replace them");
    await screen.findByText(/is in the draft now/);
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({ exhibitId: RAILS.id });
    expect(post?.headers["if-match"]).toBe('"d-exhibit.0"');
    expect(kept().header).toEqual({ blocks: [], back: "To the museum" });
    // The screen is drawn from it.
    expect(screen.getByDisplayValue("To the museum")).toBeTruthy();
  });

  it("gives one shown with the site's header its own, when asked", async () => {
    const old = without(RAILS, "header", "menu", "more");
    const { put } = serve(`/${RAILS.id}/menus`, { pages: PAGES, exhibits: [old] });
    await screen.findByText(/shown with the main site's header and menus/);
    await press("Give it its own header and menu");
    await screen.findByRole("region", { name: "Order of Main menu" });
    expect(put()[0]?.body).toEqual({
      exhibits: [{ ...old, header: "site" }],
      versions: { [RAILS.id]: 1 },
    });
  });
});

describe("items visitors no longer see (T-207i)", () => {
  it("names each on the overview, with the page to open", async () => {
    const gone = (n: number, title: string | null, deleted: boolean, place: object) => ({
      recordId: id(n),
      title,
      deleted,
      at: "2026-12-20T18:00:00.000Z",
      place,
    });
    serve(undefined, undefined, {
      [`GET /api/sites/${SITE_1}/exhibits/${RAILS.id}/gone-items`]: [
        200,
        {
          items: [
            gone(70, "Invented lamp", false, { kind: "page", id: id(2), name: "Arrival" }),
            gone(71, null, true, { kind: "exhibit", id: RAILS.id, name: RAILS.title }),
          ],
        },
      ],
    });
    const said = await screen.findByText("Visitors no longer see 2 items of this exhibit:");
    const note = said.parentElement;
    if (note === null) throw new Error("no note");
    expect(
      within(note)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Invented lamp, not public since Dec 20, 2026, on Arrival",
      "An item, deleted Dec 20, 2026, on the exhibit's header or menus",
    ]);
    expect(within(note).getByRole("link", { name: "Arrival" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/design/pages/${id(2)}/builder`,
    );
  });
});

describe("copying (T-207n)", () => {
  it("copies an exhibit from the list, and opens the copy", async () => {
    const { sent, router } = serve("");
    await screen.findByText("3 pages, always on view");
    await press("Copy Saving the depot");
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/\/design\/pages\/[^/]+\/builder$/);
    });
    expect(sent.find((s) => s.path.endsWith("/copy"))).toMatchObject({
      method: "POST",
      path: `/api/sites/${SITE_1}/exhibits/${RAILS.id}/copy`,
      body: { title: "Copy of Saving the depot" },
    });
  });

  it("copies one of its pages, never while something here isn't saved", async () => {
    const { sent } = serve(`/${RAILS.id}/pages`);
    const others = await screen.findByRole("list", { name: "Other pages, in order" });
    await within(others).findByText("Arrival");
    // Beside the arrows that move it (S-3180).
    const down = within(others).getByRole("button", { name: "Move down: Arrival" });
    expect(down.nextElementSibling?.getAttribute("aria-label")).toBe("Copy Arrival");
    await press("Copy Arrival");
    const said = await screen.findByText(/Copied as a draft: "Copy of Arrival"/);
    expect(within(said).getByRole("link").getAttribute("href")).toBe(
      `/sites/${SITE_1}/design/pages/${id(2)}-copy/builder`,
    );
    const now = await screen.findByRole("list", { name: "Other pages, in order" });
    await waitFor(() => {
      expect(within(now).getByText("Copy of Arrival")).toBeTruthy();
    });
    expect(sent.filter((s) => s.path.endsWith("/copy"))).toHaveLength(1);
    await type(/new page/i, "Yards");
    await press("Add a new page");
    expect(screen.getByRole("button", { name: "Copy Arrival" }).hasAttribute("disabled")).toBe(
      true,
    );
  });
});
