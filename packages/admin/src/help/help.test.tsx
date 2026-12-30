// @vitest-environment jsdom
// Help inside Oculus (S-3320): the button asks "this page" or "full help";
// F1 goes straight to this page's; the panel follows the person from page to
// page; the full help has contents, an index and a search, and goes back to
// where it was opened; the managers' guides are for managers alone.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.name = "";
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const server = (systemAdmin = false) =>
  fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin }],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/storage": [
      200,
      {
        levels: { organizationId: ORG_A, levels: ["Room", "Shelf", "Box", "Folder"] },
        levelsVersion: 0,
        locations: [],
        profiles: [],
      },
    ],
  });
const helpButton = () => screen.findByRole("button", { name: "Help" });
const panel = () => screen.findByRole("complementary", { name: "Help with this page" });

describe("help with this page", () => {
  it("asks which help, then shows this page's topic beside it, and closes back to the button", async () => {
    server();
    renderAt("/storage");
    await userEvent.click(await helpButton());
    expect(await screen.findByRole("group", { name: "What do you need help with?" })).toBeTruthy();
    expect(
      await screen.findByText("Looking after the collection: Rooms, shelves and boxes"),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("menuitem", { name: "This page" }));
    const help = await panel();
    const title = await within(help).findByRole("heading", { name: "Rooms, shelves and boxes" });
    await waitFor(() => {
      expect(document.activeElement).toBe(title);
    });
    // The page is still there, to work in.
    expect(screen.getByRole("heading", { name: "Storage", level: 1 })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Help with this page" })).toBeNull();
    expect(document.activeElement).toBe(await helpButton());
  });

  it("opens with F1, never the browser's own help, and follows the person to another page", async () => {
    server();
    const { router } = renderAt("/storage");
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    const press = new KeyboardEvent("keydown", { key: "F1", bubbles: true, cancelable: true });
    window.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    const help = await panel();
    await within(help).findByRole("heading", { name: "Rooms, shelves and boxes" });
    await router.navigate("/notifications");
    expect(await within(help).findByRole("heading", { name: /^Notifications/ })).toBeTruthy();
  });

  it("goes on to other topics, back and forward", async () => {
    server();
    renderAt("/storage");
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    await userEvent.keyboard("{F1}");
    const help = await panel();
    const near = await within(help).findByRole("navigation", { name: "See also" });
    expect(within(help).getByRole<HTMLButtonElement>("button", { name: "Back" }).disabled).toBe(
      true,
    );
    await userEvent.click(within(near).getByRole("link", { name: /^Condition/ }));
    expect(await within(help).findByRole("heading", { name: /^Condition/ })).toBeTruthy();
    await userEvent.click(within(help).getByRole("button", { name: "Back" }));
    expect(
      await within(help).findByRole("heading", { name: "Rooms, shelves and boxes" }),
    ).toBeTruthy();
    await userEvent.click(within(help).getByRole("button", { name: "Forward" }));
    expect(await within(help).findByRole("heading", { name: /^Condition/ })).toBeTruthy();
  });

  it("opens in a window of its own, and stays when the browser refuses one", async () => {
    server();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderAt("/storage");
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    await userEvent.keyboard("{F1}");
    const help = await panel();
    await within(help).findByRole("heading", { name: "Rooms, shelves and boxes" });
    await userEvent.click(within(help).getByRole("button", { name: "Open in its own window" }));
    expect(open.mock.calls[0]?.slice(0, 2)).toEqual([
      "/help?topic=staff%2Fcollections-care%23rooms-shelves-and-boxes",
      "oculus-help",
    ]);
    expect(await panel()).toBeTruthy();
    open.mockReturnValue(window);
    await userEvent.click(within(help).getByRole("button", { name: "Open in its own window" }));
    expect(screen.queryByRole("complementary", { name: "Help with this page" })).toBeNull();
  });

  it("prints the topic alone, and takes the copy away after", async () => {
    server();
    const print = vi.fn(() => {
      const sheets = document.querySelectorAll("body > article");
      expect(sheets).toHaveLength(1);
      expect(sheets[0]?.textContent).toContain("Find a place");
    });
    vi.stubGlobal("print", print);
    renderAt("/storage");
    await screen.findByRole("heading", { name: "Storage", level: 1 });
    await userEvent.keyboard("{F1}");
    const help = await panel();
    await within(help).findByRole("heading", { name: "Rooms, shelves and boxes" });
    await userEvent.click(within(help).getByRole("button", { name: "Print this topic" }));
    expect(print).toHaveBeenCalled();
    window.dispatchEvent(new Event("afterprint"));
    expect(document.querySelectorAll("body > article")).toHaveLength(0);
  });
});

describe("the full help", () => {
  it("opens at this page's topic, and closes back to the page", async () => {
    server();
    const { router } = renderAt("/storage?place=loose");
    await userEvent.click(await helpButton());
    await userEvent.click(await screen.findByRole("menuitem", { name: "Full help" }));
    expect(
      await screen.findByRole("heading", { name: "Rooms, shelves and boxes", level: 2 }),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/help");
    // The guide being read is open in the contents, with this topic marked.
    expect(
      screen.getByRole("link", { name: "Rooms, shelves and boxes", current: "page" }),
    ).toBeTruthy();
    // A way to the page the topic is about.
    expect(
      screen
        .getByRole("link", { name: "Take me to Rooms, shelves and boxes" })
        .getAttribute("href"),
    ).toBe("/storage");
    await userEvent.click(
      screen.getAllByRole("link", { name: /^Care that repeats/ })[0] as Element,
    );
    expect(await screen.findByRole("heading", { name: /^Care that repeats/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Rooms, shelves and boxes", level: 2 }),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Close help and go back" }));
    await waitFor(() => {
      expect(router.state.location.pathname + router.state.location.search).toBe(
        "/storage?place=loose",
      );
    });
  });

  it("searches, and has an index", async () => {
    server();
    renderAt("/help");
    const search = await screen.findByRole("textbox", { name: "Search help" });
    await userEvent.type(search, "take back the mark");
    await userEvent.click(await screen.findByRole("link", { name: /^Marking what you find/ }));
    expect(await screen.findByRole("heading", { name: "Marking what you find" })).toBeTruthy();
    await userEvent.clear(search);
    await userEvent.type(search, "zzqx");
    expect(await screen.findByText("Nothing in help has those words")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Index" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Hazards/ }));
    expect(await screen.findByRole("heading", { name: /^Condition/ })).toBeTruthy();
  });

  it("keeps the managers' guides from everyone else, even by address", async () => {
    server();
    renderAt("/help?topic=admin%2Fpostgresql");
    expect(await screen.findByText(/That topic isn't in help/)).toBeTruthy();
    expect(screen.queryByText("PostgreSQL setup")).toBeNull();
    cleanup();
    server(true);
    renderAt("/help?topic=admin%2Fpostgresql");
    expect(await screen.findByRole("heading", { name: "PostgreSQL setup", level: 2 })).toBeTruthy();
    expect(screen.getByRole("link", { name: "What each update brought" })).toBeTruthy();
  });

  it("is alone in its own window", async () => {
    window.name = "oculus-help";
    server();
    renderAt("/help");
    await screen.findByRole("textbox", { name: "Search help" });
    expect(document.querySelector("[data-help-window]")).toBeTruthy();
    const close = vi.spyOn(window, "close").mockImplementation(() => undefined);
    await userEvent.click(screen.getByRole("button", { name: "Close help" }));
    expect(close).toHaveBeenCalled();
  });
});
