// @vitest-environment jsdom
// A site's "Shown across sites" screen (S-231, D-288): in the site's menu;
// other sites' records shown here, each with Stop showing (asked first,
// sent as the DELETE the record editor uses, with this site's header, the
// result said and focused, the list read again); this site's records shown
// elsewhere, linked to the record; and, for someone the server refuses (its
// 404), a sentence instead of the lists. Every record is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SITE_1,
  SITE_2,
  fakeServer,
  me,
  openArea,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Route = Reply | ((sent: Sent) => Reply);

const PATH = `/sites/${SITE_1}/showings`;
const LISTS = `GET /api/sites/${SITE_1}/showings`;
const OURS = "77777777-7777-4777-8777-777777777771";
const THEIRS = "77777777-7777-4777-8777-777777777772";

function entry(recordId: string, title: string, home: string, on: string) {
  return {
    recordId,
    title,
    homeSiteId: home,
    homeSiteName: home === SITE_1 ? "Invented archive site" : "Invented second site",
    siteId: on,
    siteName: on === SITE_1 ? "Invented archive site" : "Invented second site",
    shownAt: "2026-12-07T10:00:00.000Z",
  };
}

function siteServer(routes: Record<string, Route>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    ...routes,
  });
}

describe("the Shown across sites screen", () => {
  it("is in the site's menu", async () => {
    siteServer({ [LISTS]: [200, { elsewhere: [], here: [], more: false }] });
    renderAt(`/sites/${SITE_1}`);
    const tabs = await openArea("Public site");
    const link = await within(tabs).findByRole("link", { name: "Shown across sites" });
    expect(link.getAttribute("href")).toBe(PATH);
  });

  it("lists both, and stops showing another site's record here after asking", async () => {
    let stopped = false;
    const sent = siteServer({
      [LISTS]: () => [
        200,
        {
          elsewhere: [entry(OURS, "Invented lantern", SITE_1, SITE_2)],
          here: stopped ? [] : [entry(THEIRS, "Invented kettle", SITE_2, SITE_1)],
          more: false,
        },
      ],
      [`DELETE /api/records/${THEIRS}/sites/${SITE_1}`]: () => {
        stopped = true;
        return [200, { recordId: THEIRS, siteId: SITE_1, shown: false }];
      },
    });
    renderAt(PATH);
    const here = await screen.findByRole("table", {
      name: "Other sites' records shown on this site",
    });
    expect(within(here).getByText("Invented kettle")).toBeTruthy();
    expect(within(here).getByText("Invented second site")).toBeTruthy();
    const elsewhere = screen.getByRole("table", {
      name: "This site's records shown on other sites",
    });
    expect(
      within(elsewhere).getByRole("link", { name: "Invented lantern" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/${OURS}`);
    // Nothing to stop from this side: the record's own screen changes where it shows.
    expect(within(elsewhere).queryByRole("button")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Stop showing Invented kettle" }));
    // Asked first: nothing sent yet.
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    expect(screen.getByText(/stops showing on Invented archive site/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Stop showing" }));
    const done = await screen.findByText("Invented kettle no longer shows on this site.");
    expect(done.closest("[aria-live]")).toBeTruthy();
    expect(document.activeElement?.contains(done)).toBe(true);
    const del = sent.find((s) => s.method === "DELETE");
    expect(del?.path).toBe(`/api/records/${THEIRS}/sites/${SITE_1}`);
    expect(del?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(del?.body).toBeUndefined();
    expect(await screen.findByText("No other site's records are shown on this site.")).toBeTruthy();
  });

  it("says when a record had already stopped showing here", async () => {
    siteServer({
      [LISTS]: [
        200,
        { elsewhere: [], here: [entry(THEIRS, "Invented kettle", SITE_2, SITE_1)], more: true },
      ],
      [`DELETE /api/records/${THEIRS}/sites/${SITE_1}`]: [
        404,
        { error: "not_found", issues: [{ path: ["recordId"], code: "unknown_record" }] },
      ],
    });
    renderAt(PATH);
    expect(await screen.findByText(/Only the newest 200 of each list/)).toBeTruthy();
    await userEvent.click(
      await screen.findByRole("button", { name: "Stop showing Invented kettle" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Stop showing" }));
    expect(await screen.findByText("That record wasn't shown here any more.")).toBeTruthy();
  });

  it("says in words when the server won't give the lists", async () => {
    siteServer({ [LISTS]: [404, { error: "not_found" }] });
    renderAt(PATH);
    expect(await screen.findByText(/Only people who manage or publish the whole/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
