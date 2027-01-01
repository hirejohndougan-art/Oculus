// @vitest-environment jsdom
// The Sites screen (S-3340, S-3350, D-1505, D-1506): a site manager makes a
// site and asks for one to be deleted, its name typed; a system manager
// answers; the trash puts one back; and every reason a site can't go is said.
import userEvent from "@testing-library/user-event";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";
import type { ManagedSite, ManagedSites } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HERE = {
  organizationId: ORG_A,
  organizationName: "Invented Society",
  siteId: SITE_1,
  siteName: "Invented Archive",
};
const archive: ManagedSite = {
  siteId: SITE_1,
  name: "Invented Archive",
  publicPath: "archive",
  access: "open",
  records: 1,
  managers: ["Sita Manager"],
  manages: true,
  deletion: null,
};
const asked = {
  state: "asked" as const,
  reason: "It moved to the library.",
  askedBy: "Sita Manager",
  askedAt: "2026-12-29T20:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  trashedAt: null,
  keptUntil: null,
};
const trash = {
  ...asked,
  state: "trash" as const,
  decidedBy: "Rosa Root",
  decidedAt: "2026-12-29T21:00:00.000Z",
  trashedAt: "2026-12-29T21:00:00.000Z",
  keptUntil: "2027-01-28T21:00:00.000Z",
};
const page = (over: Partial<ManagedSites> = {}): ManagedSites => ({
  systemManager: false,
  mayCreate: true,
  trashDays: 30,
  base: "https://oculus.example.org/",
  fixed: [],
  sites: [archive],
  ...over,
});
function serve(data: ManagedSites, more: Parameters<typeof fakeServer>[0] = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([HERE]), systemAdmin: data.systemManager }],
    "GET /api/managed-sites": [200, data],
    ...more,
  });
}
const path = `/api/managed-sites/${SITE_1}`;
const changes = (sent: readonly Sent[]) =>
  sent.filter((s) => s.path.startsWith("/api/managed-sites/") || s.path === "/api/sites");

describe("the Sites screen", () => {
  it("asks for a site to be deleted only with a reason and its name typed", async () => {
    const sent = serve(page(), { [`POST ${path}/deletion`]: [200, page()] });
    renderAt("/manage-sites");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete: Invented Archive" }));
    const form = screen.getByRole("form", { name: "Delete Invented Archive?" });
    expect(form.textContent).toContain("at least 30 days");
    expect(form.textContent).toContain("A system manager is asked first");
    const send = within(form).getByRole<HTMLButtonElement>("button", {
      name: "Ask for it to be deleted",
    });
    await user.type(within(form).getByLabelText("Why?"), "It moved.");
    await user.type(within(form).getByLabelText(/type its name/), "Invented");
    expect(send.disabled).toBe(true);
    await user.type(within(form).getByLabelText(/type its name/), " Archive");
    await user.click(send);
    await screen.findByText(/Nothing changes until they answer/);
    expect(changes(sent).map((s) => s.body)).toEqual([
      { name: "Invented Archive", reason: "It moved." },
    ]);
  });

  it("says each thing that keeps a site from being deleted", async () => {
    serve(page({ systemManager: true }), {
      [`POST ${path}/deletion`]: [
        409,
        {
          error: "site_in_use",
          issues: ["loans_open", "shared_elsewhere"].map((code) => ({
            path: ["siteId"],
            code,
            message: "x",
          })),
        },
      ],
    });
    renderAt("/manage-sites");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete: Invented Archive" }));
    await user.type(screen.getByLabelText("Why?"), "It moved.");
    await user.type(screen.getByLabelText(/type its name/), "Invented Archive");
    await user.click(screen.getByRole("button", { name: "Put it in the trash" }));
    expect(await screen.findByText(/on a loan that isn’t closed/)).toBeTruthy();
    expect(screen.getByText(/shown on another site/)).toBeTruthy();
    // Still there to try again.
    expect(screen.getByRole("form", { name: "Delete Invented Archive?" })).toBeTruthy();
  });

  it("lets a system manager approve or say no, and its site manager only take it back", async () => {
    const waiting = page({ sites: [{ ...archive, deletion: asked }] });
    const sent = serve(
      { ...waiting, systemManager: true },
      { [`PUT ${path}/deletion`]: [200, waiting] },
    );
    const view = renderAt("/manage-sites");
    const user = userEvent.setup();
    expect(await screen.findByText("It moved to the library.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Approve, to the trash: Invented Archive" }),
    );
    // Asked once more before it closes.
    expect(changes(sent)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Approve, to the trash" }));
    await waitFor(() => {
      expect(changes(sent).map((s) => s.body)).toEqual([{ approve: true }]);
    });
    view.unmount();

    serve(waiting);
    renderAt("/manage-sites");
    await screen.findByRole("button", { name: "Take the request back: Invented Archive" });
    expect(screen.queryByRole("button", { name: /Approve|Say no|^Delete/ })).toBeNull();
  });

  it("puts a site in the trash back, and says how long it is kept and that nothing erases it", async () => {
    const sent = serve(
      page({
        sites: [archive, { ...archive, siteId: SITE_2, name: "Old Branch", deletion: trash }],
      }),
      { [`POST /api/managed-sites/${SITE_2}/restore`]: [200, page()] },
    );
    renderAt("/manage-sites");
    const bin = await screen.findByRole("region", { name: "Trash" });
    expect(bin.textContent).toContain("doesn’t erase it by itself");
    expect(bin.textContent).toMatch(/Kept at least until .*2027/);
    // Nothing else is done to a site in the trash.
    expect(within(bin).getAllByRole("button")).toHaveLength(1);
    await userEvent
      .setup()
      .click(within(bin).getByRole("button", { name: "Put it back: Old Branch" }));
    await waitFor(() => {
      expect(changes(sent)).toHaveLength(1);
    });
  });

  it("makes a site with the look chosen for it, live at once (S-3730)", async () => {
    const theme = (key: string, name: string) => ({
      theme: { key, name, description: "", colors: { page: "#ffffff", accent: "#123456" } },
    });
    const design = `/api/sites/${SITE_2}/design`;
    const sent = serve(page(), {
      "GET /api/themes": [
        200,
        { themes: [theme("reading-room", "Reading Room"), theme("timeline", "Timeline")] },
      ],
      "POST /api/sites": [201, { site: { id: SITE_2, name: "Cemetery" } }],
      [`GET ${design}`]: [200, { draft: { theme: null } }],
      [`PUT ${design}/theme`]: [200, { theme: { settings: { version: 1 } } }],
      [`POST ${design}/publish`]: [200, { published: ["theme"] }],
    });
    renderAt("/manage-sites");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Make a site" }));
    // The usual look unless another is chosen.
    const usual = await screen.findByRole<HTMLInputElement>("radio", { name: "Reading Room" });
    expect(usual.checked).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Timeline" }));
    await user.type(screen.getByLabelText("Its name"), "Cemetery");
    await user.click(screen.getByRole("button", { name: "Make the site" }));
    await screen.findByText(/Cemetery is made\./);
    expect(sent.filter((c) => c.method !== "GET").map((c) => c.body)).toEqual([
      expect.objectContaining({ name: "Cemetery" }),
      { themeKey: "timeline", adjustments: {} },
      { only: ["theme"] },
    ]);
  });

  it("says so when the site is made but its look couldn't be set (S-3730)", async () => {
    serve(page(), {
      "GET /api/themes": [
        200,
        { themes: [{ theme: { key: "timeline", name: "Timeline", colors: {} } }] },
      ],
      "POST /api/sites": [201, { site: { id: SITE_2, name: "Cemetery" } }],
      [`GET /api/sites/${SITE_2}/design`]: [403, { error: "forbidden" }],
    });
    renderAt("/manage-sites");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Make a site" }));
    await user.click(await screen.findByRole("radio", { name: "Timeline" }));
    await user.type(screen.getByLabelText("Its name"), "Cemetery");
    await user.click(screen.getByRole("button", { name: "Make the site" }));
    expect(await screen.findByText(/Cemetery is made\. Its look couldn.t be set/)).toBeTruthy();
  });

  it("makes a site, saying who manages it and that it starts closed", async () => {
    const sent = serve(page(), {
      "POST /api/sites": [201, { site: { id: SITE_2, name: "Cemetery" } }],
    });
    renderAt("/manage-sites");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Make a site" }));
    expect(screen.getByText(/You become its site manager. It starts closed/)).toBeTruthy();
    await user.type(screen.getByLabelText("Its name"), "Cemetery");
    await user.click(screen.getByRole("button", { name: "Make the site" }));
    expect((await screen.findByRole("link", { name: "Open Cemetery" })).getAttribute("href")).toBe(
      `/sites/${SITE_2}/home`,
    );
    expect(changes(sent)[0]?.body).toEqual({ organizationId: ORG_A, name: "Cemetery" });
  });

  it("offers nothing to someone who manages no site", async () => {
    fakeServer({
      "GET /api/me": [200, me([HERE])],
      "GET /api/managed-sites": [403, { error: "not_permitted" }],
    });
    renderAt("/manage-sites");
    expect(await screen.findByText(/for a site’s managers and for system managers/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a site" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Manage sites" })).toBeNull();
  });
});
