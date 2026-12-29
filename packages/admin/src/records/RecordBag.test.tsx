// @vitest-environment jsdom
// "Make a bag" on a record's screen (S-539): a system manager asks for a
// bag of the record, or of an archival unit with everything under it, as
// the public sees it here or (with full bags on) with every field; nobody
// else sees the panel, and one that can't be made is said so. Everything
// is invented.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { RecordBagLazy } from "./RecordBagLazy";
import { RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply, ALL } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BAGS = "/api/system/preservation/bags";
const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org" as string | null,
};
const VIEW = {
  settings: { fullBags: false, version: 1, changedAt: null },
  available: true,
  partBytes: 1,
  bags: [] as unknown[],
};

function show(
  options: {
    readonly view?: unknown;
    readonly isUnit?: boolean;
    readonly admin?: boolean;
    readonly site?: typeof A1;
    readonly post?: Reply;
  } = {},
) {
  const sent = fakeServer({
    "GET /api/me": [200, { ...me([options.site ?? A1]), systemAdmin: options.admin ?? true }],
    [`GET ${BAGS}`]: [200, options.view ?? VIEW],
    [`POST ${BAGS}`]: options.post ?? [202, { id: "x" }],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordBagLazy recordId={RECORD_ID} siteId={SITE_1} isUnit={options.isUnit ?? false} />
    </QueryClientProvider>,
  );
  return sent;
}
const labels = async () =>
  within(await screen.findByRole("combobox", { name: "What it holds:" }))
    .getAllByRole("option")
    .map((o) => o.textContent);

describe("Make a bag on a record", () => {
  it("asks for a public bag of the record on this site", async () => {
    const sent = show();
    expect(await labels()).toEqual(["This record and its files, as the public sees it"]);
    fireEvent.click(screen.getByRole("button", { name: "Make the bag" }));
    expect(await screen.findByText(/^Asked for\./)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({
      scope: "record",
      recordId: RECORD_ID,
      contents: "public",
      siteId: SITE_1,
    });
    expect(screen.getByRole("link", { name: /Bags asked for/ }).getAttribute("href")).toBe(
      "/settings/bags",
    );
  });

  it("offers an archival unit with everything under it, and full bags while they are on", async () => {
    const sent = show({
      isUnit: true,
      view: { ...VIEW, settings: { ...VIEW.settings, fullBags: true } },
    });
    expect(await labels()).toEqual([
      "This unit and everything filed under it, as the public sees it",
      "This unit and everything filed under it, with every field and file (a full bag, staff data included)",
      "This record and its files, as the public sees it",
      "This record and its files, with every field and file (a full bag, staff data included)",
    ]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "collection:full" } });
    fireEvent.click(screen.getByRole("button", { name: "Make the bag" }));
    await screen.findByText(/^Asked for\./);
    // A full bag names no site.
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({
      scope: "collection",
      recordId: RECORD_ID,
      contents: "full",
    });
  });

  it("says when there is nothing to make one of, one is being made, or another was first", async () => {
    show({ site: { ...A1, publicOrigin: null } });
    expect(await screen.findByText(/there is nothing to make a bag of/)).toBeTruthy();
    cleanup();
    show({ view: { ...VIEW, bags: [{ state: "building" }] } });
    expect(await screen.findByText(/One bag is made at a time/)).toBeTruthy();
    cleanup();
    show({ post: [409, { error: "bag_in_progress" }] });
    fireEvent.click(await screen.findByRole("button", { name: "Make the bag" }));
    expect(await screen.findByText(/A bag is being made/)).toBeTruthy();
    expect(screen.queryByText(/^Asked for\./)).toBeNull();
  });

  it("offers the button again once the bag being made is done (S-1889)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let building = true;
      fakeServer({
        "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
        [`GET ${BAGS}`]: () => [200, { ...VIEW, bags: building ? [{ state: "building" }] : [] }],
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <RecordBagLazy recordId={RECORD_ID} siteId={SITE_1} isUnit={false} />
        </QueryClientProvider>,
      );
      const button = async () =>
        (await screen.findByRole("button", { name: "Make the bag" })).hasAttribute("disabled");
      expect(await button()).toBe(true);
      building = false;
      await vi.advanceTimersByTimeAsync(31_000);
      await waitFor(async () => {
        expect(await button()).toBe(false);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows nothing to anyone else, nor asks the server", async () => {
    const sent = show({ admin: false });
    await waitFor(() => {
      expect(sent.some((r) => r.path === "/api/me")).toBe(true);
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Make a bag")).toBeNull();
    expect(sent.some((r) => r.path === BAGS)).toBe(false);
  });

  it("is on the record's own screen", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      [`GET /api/records/${RECORD_ID}`]: [200, recordReply({ can: ALL })],
      "POST /api/records/check": [200, { issues: [] }],
      [`GET ${BAGS}`]: [200, VIEW],
    });
    renderAt(`/sites/${SITE_1}/records/${RECORD_ID}?tab=workflow`);
    expect(await screen.findByRole("heading", { name: "Make a bag", hidden: true })).toBeTruthy();
  });
});
