// The portal's last page (S-1586): it offers no page after it, which would be
// a page not found. The search is a stand-in; every value is invented.
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@oculus/db";

const found = Array.from({ length: 20 }, () => ({
  organizationId: "o",
  siteId: "s",
  recordId: "not one of ours",
}));
vi.mock("@oculus/db", async (original) => ({
  ...(await original<typeof import("@oculus/db")>()),
  searchPortal: () => Promise.resolve(found),
}));
vi.mock("@oculus/db/on-demand", async (original) => ({
  ...(await original<typeof import("@oculus/db/on-demand")>()),
  portalMembers: () => Promise.resolve([]),
}));
const { MAX_PORTAL_PAGE, portalQuery, readPortal } = await import("./public-portal.js");

describe("the portal's last page (S-1586)", () => {
  it("offers another page up to the last, and none after it", async () => {
    const none = undefined as unknown as Database;
    const at = (page: number) => readPortal({ reader: none, staffDb: none, sites: [] }, "x", page);
    expect((await at(MAX_PORTAL_PAGE - 1)).more).toBe(true);
    expect((await at(MAX_PORTAL_PAGE)).more).toBe(false);
    expect(portalQuery("x", String(MAX_PORTAL_PAGE + 1))).toBeUndefined();
  });
});
