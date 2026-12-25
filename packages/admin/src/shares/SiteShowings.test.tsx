// @vitest-environment jsdom
// "Show on these sites" on a record's screen (T-122, D-288): the home site
// ticked and fixed, ticking another site shows the record there and
// unticking takes it off (each said in words, the list read again), sites
// the person may not change disabled, nothing to tick before it is
// published, and no panel at all for someone the server refuses.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SITE_1,
  SITE_2,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import {
  A1,
  ALL,
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "../records/records.fixtures";
import { forgetLists } from "../records/listMemory";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

type Route = Reply | ((sent: Sent) => Reply);

// The Rights and access tab (S-620).
const PATH = `/sites/${SITE_1}/records/${RECORD_ID}?tab=access`;
const API = `/api/records/${RECORD_ID}`;
const SITE_3 = "66666666-6666-4666-8666-666666666666";

function recordServer(state: string, routes: Record<string, Route> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    [`GET ${API}`]: [200, { ...recordReply({ can: ALL }), state }],
    [`GET ${API}/versions?limit=100`]: [200, VERSIONS_REPLY],
    [`GET ${API}/shares`]: [200, { shares: [] }],
    "POST /api/records/check": [200, { issues: [] }],
    ...routes,
  });
}

function sites(shownOn2: boolean) {
  return {
    recordId: RECORD_ID,
    published: true,
    sites: [
      {
        siteId: SITE_1,
        name: "Invented archive site",
        shown: true,
        home: true,
        shownAt: null,
        canChange: false,
      },
      {
        siteId: SITE_2,
        name: "Invented second site",
        shown: shownOn2,
        home: false,
        shownAt: shownOn2 ? "2026-12-07T10:00:00.000Z" : null,
        canChange: true,
      },
      {
        siteId: SITE_3,
        name: "Invented third site",
        shown: true,
        home: false,
        shownAt: "2026-12-07T09:00:00.000Z",
        canChange: false,
      },
    ],
  };
}

async function panel() {
  return within(
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the panel is a section
    (await screen.findByRole("heading", { name: "Show on these sites" })).closest("section")!,
  );
}

describe("Show on these sites", () => {
  it("ticks a site to show the record there and unticks it to take it off", async () => {
    let shown = false;
    const sent = recordServer("published", {
      [`GET ${API}/sites`]: () => [200, sites(shown)],
      [`POST ${API}/sites`]: () => {
        shown = true;
        return [200, sites(true)];
      },
      [`DELETE ${API}/sites/${SITE_2}`]: () => {
        shown = false;
        return [200, { recordId: RECORD_ID, siteId: SITE_2, shown: false }];
      },
    });
    renderAt(PATH);
    const p = await panel();
    const home = await p.findByRole("checkbox", { name: /Invented archive site \(home site/ });
    expect((home as HTMLInputElement).checked).toBe(true);
    expect((home as HTMLInputElement).disabled).toBe(true);
    const third = p.getByRole("checkbox", { name: "Invented third site" });
    expect((third as HTMLInputElement).disabled).toBe(true);
    const second = p.getByRole("checkbox", { name: "Invented second site" });
    expect((second as HTMLInputElement).checked).toBe(false);
    await userEvent.click(second);
    expect(await p.findByText(/^Shown on Invented second site\./)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST" && s.path === `${API}/sites`)?.body).toEqual({
      siteId: SITE_2,
    });
    await waitFor(() => {
      expect(
        p.getByRole<HTMLInputElement>("checkbox", { name: "Invented second site" }).checked,
      ).toBe(true);
    });
    await userEvent.click(p.getByRole("checkbox", { name: "Invented second site" }));
    expect(await p.findByText("No longer shown on Invented second site.")).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE" && s.path === `${API}/sites/${SITE_2}`)).toBe(
      true,
    );
  });

  it("says a record must be published first", async () => {
    recordServer("draft", {
      [`GET ${API}/sites`]: [200, { recordId: RECORD_ID, published: false, sites: [] }],
    });
    renderAt(PATH);
    const p = await panel();
    expect(await p.findByText(/Only a published record is shown on other sites/)).toBeTruthy();
    expect(p.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("shows no panel to someone the server refuses", async () => {
    recordServer("published", {
      [`GET ${API}/sites`]: [403, { error: "not_permitted" }],
    });
    renderAt(PATH);
    expect(await screen.findByRole("heading", { name: "Sharing with other sites" })).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Show on these sites" })).toBeNull();
    });
  });
});
