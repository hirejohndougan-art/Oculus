// @vitest-environment jsdom
// The reading room, from the full review (F47, S-1963): one researcher's form
// is never saved over another's, the note on the ID seen outlives a save, a
// list that couldn't be read or didn't fit says so, and days are this place's
// own (S-1967). Every person and record here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

const zone = process.env.TZ;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PAT = "a1111111-1111-4111-8111-111111111111";
const SAM = "a2222222-2222-4222-8222-222222222222";
const REC = "e1111111-1111-4111-8111-111111111111";
const researcher = (id: string, name: string, extra = {}) => ({
  version: 1,
  researcher: { id, siteId: SITE_1, name, ...extra },
});
const out = {
  checkout: {
    id: "c1111111-1111-4111-8111-111111111111",
    researcherId: PAT,
    siteId: SITE_1,
    recordId: REC,
    requestedOn: "2026-12-01",
  },
  recordHidden: false,
  status: "out",
  outAt: "2026-12-03T01:30:00.000Z",
  returnedAt: null,
  researcherName: "Pat Invented",
};

function server(more = {}) {
  const pat = researcher(PAT, "Pat Invented", { idChecked: true, idCheckNote: "State card seen" });
  const sam = researcher(SAM, "Sam Invented");
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/researchers": [200, { researchers: [pat, sam], more: false }],
    [`GET /api/researchers/${PAT}`]: [200, { researcher: pat, visits: [] }],
    [`GET /api/researchers/${SAM}`]: [200, { researcher: sam, visits: [] }],
    [`GET /api/checkouts?researcherId=${PAT}`]: [200, { checkouts: [], more: false }],
    [`GET /api/checkouts?researcherId=${SAM}`]: [200, { checkouts: [], more: false }],
    [`PUT /api/researchers/${PAT}`]: [200, pat],
    ...more,
  });
}
const name = () => screen.findByLabelText<HTMLInputElement>(/^Name/);

describe("a researcher's form", () => {
  it("shows the researcher whose page is open, not the one before", async () => {
    server();
    const { router } = renderAt(`/researchers/${PAT}`);
    expect((await name()).value).toBe("Pat Invented");
    await router.navigate(`/researchers/${SAM}`);
    await screen.findByRole("heading", { level: 1, name: "Sam Invented" });
    await router.navigate(-1);
    await screen.findByRole("heading", { level: 1, name: "Pat Invented" });
    expect((await name()).value).toBe("Pat Invented");
  });

  it("keeps the note on the ID that was seen, which it doesn't show", async () => {
    const sent = server();
    renderAt(`/researchers/${PAT}`);
    await userEvent.type(await screen.findByLabelText(/^Phone/), "555 0100");
    await userEvent.click(screen.getByRole("button", { name: "Save researcher" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        researcher: {
          siteId: SITE_1,
          name: "Pat Invented",
          phone: "555 0100",
          idChecked: true,
          idCheckNote: "State card seen",
        },
      });
    });
  });

  it("says when what they asked for couldn't be read, never that there is nothing", async () => {
    server({ [`GET /api/checkouts?researcherId=${PAT}`]: [403, { error: "not_permitted" }] });
    renderAt(`/researchers/${PAT}`);
    expect((await screen.findByRole("alert")).textContent).toMatch(/may not see researchers/);
    expect(screen.queryByText("Nothing here.")).toBeNull();
  });
});

describe("the closing-time list", () => {
  it("says when some were left out, and the day here on which one went out", async () => {
    process.env.TZ = "America/Chicago";
    server({ "GET /api/checkouts?status=out": [200, { checkouts: [out], more: true }] });
    renderAt("/checkouts");
    expect(await screen.findByText(/only the first 1,000 are listed/)).toBeTruthy();
    expect(screen.getByText(/Dec 2, 2026/)).toBeTruthy();
    expect(screen.queryByText(/Dec 3, 2026/)).toBeNull();
  });
});

describe("the statistics", () => {
  it("start with this month here, on the last evening of one too", async () => {
    process.env.TZ = "America/Chicago";
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T03:00:00Z") });
    server();
    renderAt("/reading-room/statistics");
    expect((await screen.findByLabelText<HTMLInputElement>(/To month/)).value).toBe("2026-12");
    expect(screen.getByLabelText<HTMLInputElement>(/From month/).value).toBe("2026-01");
  });
});
