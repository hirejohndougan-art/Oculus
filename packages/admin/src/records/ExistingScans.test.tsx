// @vitest-environment jsdom
// Choosing files already in Oculus (T-120): search the site's scans, tick
// some, link them to the item (a PUT with `represents` set); a scan that
// already shows another item asks before it is moved. Names are invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import { ExistingScans, relinked } from "./ExistingScans";
import { A1, RECORD_ID } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FREE = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const TAKEN = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const OTHER_ITEM = "cccccccc-3333-4333-8333-cccccccccccc";

function listed(id: string, title: string, kind = "digital_asset") {
  return {
    recordId: id,
    title,
    kind,
    recordTypeKey: null,
    siteId: SITE_1,
    state: "draft",
    version: 1,
    updatedAt: "2026-12-01T12:00:00.000Z",
  };
}

function stored(id: string, represents?: string) {
  return {
    record: {
      id,
      organizationId: "org",
      kind: "digital_asset",
      title: id === FREE ? "Ledger scan" : "Photo scan",
      templateKey: "t-any",
      createdAt: "2026-12-01T12:00:00.000Z",
      updatedAt: "2026-12-01T12:00:00.000Z",
      fields: {},
      mediaType: "image/png",
      ...(represents === undefined ? {} : { represents }),
    },
    version: 3,
  };
}

function show(onLinked = vi.fn().mockResolvedValue(undefined)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExistingScans siteId={SITE_1} recordId={RECORD_ID} linked={new Set()} onLinked={onLinked} />
    </QueryClientProvider>,
  );
  return onLinked;
}

describe("choosing files already in Oculus (T-120)", () => {
  it("keeps only what the server keeps, with the new represents", () => {
    const record = { ...stored(FREE).record, createdAt: "x" };
    expect(relinked(record, RECORD_ID)).toEqual({
      kind: "digital_asset",
      title: "Ledger scan",
      templateKey: "t-any",
      fields: {},
      mediaType: "image/png",
      represents: RECORD_ID,
    });
  });

  it("searches, links the ticked scan and says so", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/record-types": [200, { recordTypes: [] }],
      // Scans only, so a common word's items never fill the list (S-1732).
      "GET /api/records?q=ledger&kind=digital_asset&limit=100": [
        200,
        { records: [listed(FREE, "Ledger scan")], next: null },
      ],
      [`GET /api/records/${FREE}`]: [200, stored(FREE)],
      [`GET /api/records/${FREE}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`PUT /api/records/${FREE}`]: [200, { record: stored(FREE).record, version: 4 }],
    });
    const onLinked = show();
    await userEvent.type(screen.getByLabelText(/Search this site/), "ledger");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("Ledger scan")).toBeTruthy();
    await userEvent.click(screen.getByRole("checkbox", { name: "Ledger scan" }));
    await userEvent.click(screen.getByRole("button", { name: "Link 1 file to this item" }));
    await waitFor(() => {
      expect(screen.getByText("Linked.")).toBeTruthy();
    });
    // Named by its title, though it has left the list it was ticked in (S-1732).
    expect(screen.getByRole("list", { name: "Result of linking" }).textContent).toBe(
      "Ledger scanLinked.",
    );
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toMatchObject({ record: { represents: RECORD_ID } });
    expect(onLinked).toHaveBeenCalled();
  });

  it("asks before moving a scan that shows another item", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/records?q=photo&kind=digital_asset&limit=100": [
        200,
        { records: [listed(TAKEN, "Photo scan")], next: null },
      ],
      [`GET /api/records/${TAKEN}`]: [200, stored(TAKEN, OTHER_ITEM)],
      [`GET /api/records/${TAKEN}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`PUT /api/records/${TAKEN}`]: [200, { record: stored(TAKEN).record, version: 4 }],
    });
    show();
    await userEvent.type(screen.getByLabelText(/Search this site/), "photo");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Photo scan" }));
    await userEvent.click(screen.getByRole("button", { name: "Link 1 file to this item" }));
    expect(await screen.findByText(/already shows another item/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Move and link" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
  });

  it("lists the newest scans without words, whatever their record type (S-1732)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/records?kind=digital_asset&limit=100": [
        200,
        { records: [listed(FREE, "Ledger scan")], next: null },
      ],
      [`GET /api/records/${FREE}/files`]: [200, { files: [], maxFileBytes: 4096 }],
    });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("checkbox", { name: "Ledger scan" })).toBeTruthy();
    expect(sent.filter((s) => s.path.startsWith("/api/records?"))).toHaveLength(1);
  });

  it("asks again when another scan is ticked after the warning (S-1732)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/records?kind=digital_asset&limit=100": [
        200,
        { records: [listed(TAKEN, "Photo scan"), listed(FREE, "Ledger scan")], next: null },
      ],
      [`GET /api/records/${TAKEN}`]: [200, stored(TAKEN, OTHER_ITEM)],
      [`GET /api/records/${FREE}`]: [200, stored(FREE, OTHER_ITEM)],
      [`GET /api/records/${TAKEN}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`GET /api/records/${FREE}/files`]: [200, { files: [], maxFileBytes: 4096 }],
    });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Photo scan" }));
    await userEvent.click(screen.getByRole("button", { name: "Link 1 file to this item" }));
    expect(await screen.findByText(/"Photo scan" already shows another item/)).toBeTruthy();
    await userEvent.click(screen.getByRole("checkbox", { name: "Ledger scan" }));
    expect(screen.queryByRole("button", { name: "Move and link" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Link 2 files to this item" }));
    expect(await screen.findByText(/2 of these already show other items/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });
});
