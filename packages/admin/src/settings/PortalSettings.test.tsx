// @vitest-environment jsdom
// Settings › Portal (T-161b, D-489): the organization's sites, which are in
// the install's portal; putting one in asks first and sends the
// confirmation; taking one out doesn't ask; names shown as text.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = {
  ...me([
    {
      siteId: SITE_1,
      organizationId: ORG_A,
      siteName: "Invented archive site",
      organizationName: "Invented Archive",
    },
  ]),
  systemAdmin: true,
};
const OUT = {
  siteId: SITE_1,
  name: "Invented archive site <img src=x onerror=alert(1)>",
  inPortal: false,
  joinedAt: null,
};
const IN = {
  siteId: SITE_2,
  name: "Invented museum site",
  inPortal: true,
  joinedAt: "2026-12-14T09:00:00.000Z",
};

describe("the Portal settings", () => {
  it("is a tab of System settings", async () => {
    fakeServer({ "GET /api/me": [200, admin], "GET /api/system/portal": [200, { sites: [] }] });
    renderAt("/settings/portal");
    const tab = await screen.findByRole("link", { name: "Portal" });
    expect(tab.getAttribute("href")).toBe("/settings/portal");
  });

  it("puts a site in after asking, and takes one out without asking", async () => {
    let joined = false;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/portal": () => [
        200,
        { sites: [joined ? { ...OUT, inPortal: true, joinedAt: IN.joinedAt } : OUT, IN] },
      ],
      [`POST /api/system/portal/sites/${SITE_1}`]: () => {
        joined = true;
        return [200, { sites: [] }];
      },
      [`POST /api/system/portal/sites/${SITE_2}`]: [200, { sites: [] }],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/portal");
    expect(await screen.findByText(OUT.name)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Yes, since 2026-12-14")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: `Put ${OUT.name} in the portal` }));
    // Asked first: nothing sent yet.
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Put it in" }));
    expect(await screen.findByText(`${OUT.name} is in the portal.`)).toBeTruthy();
    const put = sent.find((s) => s.path === `/api/system/portal/sites/${SITE_1}`);
    expect(put?.body).toEqual({ inPortal: true, confirm: true });
    await user.click(
      screen.getByRole("button", { name: "Take Invented museum site out of the portal" }),
    );
    expect(
      await screen.findByText("Invented museum site is no longer in the portal."),
    ).toBeTruthy();
    const out = sent.find((s) => s.path === `/api/system/portal/sites/${SITE_2}`);
    expect(out?.body).toEqual({ inPortal: false });
  });
});
