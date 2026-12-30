// @vitest-environment jsdom
// The screens for requests for copies (S-630, D-711): the waiting ones
// first, one recorded, one approved by someone who may, delivered with a
// file and a reference, its fee kept; an editor who may not approve is told
// so; and how a digital file was made. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localToday } from "../events/RecordEvents";
import { SITE_1, fakeServer } from "../testing.fixtures";
import CopyPanel from "./CopyPanel";
import RecordRequests from "./RecordRequests";
import RequestList from "./RequestList";
import RequestScreen from "./RequestScreen";
import type { Request, RequestSummary, RequestView } from "./reproduction-words";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MAP = "11111111-1111-4111-8111-111111111111";
const HIDDEN = "22222222-2222-4222-8222-222222222222";
const SCAN = "33333333-3333-4333-8333-333333333333";
const ID = "44444444-4444-4444-8444-444444444444";
const RIGHT = "55555555-5555-4555-8555-555555555555";
const ONE = `/api/reproduction-requests/${ID}`;
const LIST = `GET /api/reproduction-requests?siteId=${SITE_1}`;

const summary = (extra: Partial<RequestSummary> = {}): RequestSummary => ({
  id: ID,
  siteId: SITE_1,
  status: "asked",
  requester: "Invented <b>Author</b>",
  purpose: "website",
  askedOn: "2026-12-01",
  neededBy: "2026-12-20",
  items: 2,
  open: true,
  late: true,
  unpaid: false,
  ...extra,
});
const request = (extra: Partial<Request> = {}): Request => ({
  status: "asked",
  askedOn: "2026-12-01",
  requester: "Invented Author",
  requesterId: null,
  purpose: "website",
  details: "",
  items: [
    { recordId: MAP, what: "Whole sheet" },
    { recordId: HIDDEN, what: "" },
  ],
  neededBy: null,
  decidedOn: null,
  decision: "",
  fee: { amount: "25.00", currency: "USD" },
  feePaidOn: null,
  rightsId: null,
  credit: "",
  deliveredOn: null,
  deliveredHow: "",
  copies: [],
  note: "",
  ...extra,
});
const view = (extra: Partial<RequestView> = {}, r: Partial<Request> = {}): RequestView => ({
  id: ID,
  siteId: SITE_1,
  request: request(r),
  open: true,
  version: 1,
  mayEdit: true,
  mayDecide: true,
  titles: { [MAP]: "Invented map" },
  rights: [
    {
      id: RIGHT,
      siteId: SITE_1,
      kind: "right",
      party: "Invented Heirs",
      holder: "known",
      state: "in_force",
      recordIds: [MAP],
    },
  ],
  history: [{ version: 1, savedBy: "Ada", savedAt: "2026-12-21T00:00:00.000Z" }],
  ...extra,
});

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter(
    [
      { path, element },
      { path: "*", element: <p>elsewhere</p> },
    ],
    { initialEntries: [at] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <main>
        <RouterProvider router={router} />
      </main>
    </QueryClientProvider>,
  );
  return router;
}
const openList = () =>
  show(<RequestList />, "/sites/:siteId/copy-requests", `/sites/${SITE_1}/copy-requests`);
const openOne = () =>
  show(
    <RequestScreen />,
    "/sites/:siteId/copy-requests/:requestId",
    `/sites/${SITE_1}/copy-requests/${ID}`,
  );
const typeIn = async (name: string | RegExp, words: string) => {
  await userEvent.type(screen.getByRole("textbox", { name }), words);
};

describe("the list", () => {
  it("puts what waits first, as text, and records a request", async () => {
    const sent = fakeServer({
      [LIST]: [
        200,
        {
          requests: [
            summary(),
            summary({ id: RIGHT, status: "delivered", open: false, late: false }),
          ],
          mayAdd: true,
        },
      ],
      "GET /api/records?q=map&*": [
        200,
        { records: [{ recordId: MAP, title: "Invented map", kind: "object" }] },
      ],
      "POST /api/reproduction-requests": [201, view()],
    });
    const router = openList();
    const open = await screen.findByRole("list", {
      name: "Waiting for an answer, copies or a fee",
    });
    expect(open.textContent).toBe(
      "Invented <b>Author</b>A website · Asked · asked 2026-12-01 · 2 records · late: needed by 2026-12-20",
    );
    expect(screen.getByRole("list", { name: "Finished" }).textContent).toContain("Delivered");
    await userEvent.click(screen.getByRole("button", { name: "Record a request" }));
    await typeIn(/Who asked/, "A. B.");
    const items = screen.getByRole("group", { name: "What is asked for" });
    await userEvent.type(within(items).getByRole("textbox"), "map");
    await userEvent.click(within(items).getByRole("button", { name: "Search" }));
    await userEvent.click(await within(items).findByRole("button", { name: /Invented map/ }));
    await typeIn(/What of it/, "The front");
    await userEvent.click(screen.getByRole("button", { name: "Save the request" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/copy-requests/${ID}`);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      siteId: SITE_1,
      request: {
        askedOn: localToday(),
        requester: "A. B.",
        requesterId: null,
        purpose: "publication",
        details: "",
        items: [{ recordId: MAP, what: "The front" }],
        neededBy: null,
        fee: null,
        feePaidOn: null,
        rightsId: null,
        credit: "",
        note: "",
      },
    });
  });

  it("says so when the site isn't the person's to read", async () => {
    fakeServer({});
    openList();
    expect(await screen.findByText(/You can't see this site's requests for copies/)).toBeTruthy();
  });
});

describe("one request", () => {
  it("shows the rights known, and is approved with its other facts kept", async () => {
    const sent = fakeServer({ [`GET ${ONE}`]: [200, view()], [`PUT ${ONE}`]: [200, view()] });
    openOne();
    const items = await screen.findByRole("region", { name: "What is asked for" });
    expect(items.textContent).toContain("Invented map · Whole sheet");
    expect(items.textContent).toContain("Right someone holds: Invented Heirs");
    expect(items.textContent).toContain("Something you can't see");
    await typeIn(/Conditions, or why/, "Credit us.");
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        request: request({
          status: "approved",
          decidedOn: localToday(),
          decision: "Credit us.",
        }),
        expectedVersion: 1,
      });
    });
  });

  it("tells an editor who may not approve that it waits", async () => {
    fakeServer({ [`GET ${ONE}`]: [200, view({ mayDecide: false })] });
    openOne();
    expect(await screen.findByText(/It waits for someone who may publish/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("is delivered with a file, its reference, and copies made for it", async () => {
    const approved = { status: "approved", decidedOn: "2026-12-02" };
    const sent = fakeServer({
      [`GET ${ONE}`]: [200, view({}, approved)],
      [`GET /api/records/${MAP}/scans`]: [200, { scans: [{ id: SCAN, title: "Invented scan" }] }],
      [`PUT ${ONE}`]: [200, view({}, approved)],
    });
    openOne();
    await userEvent.click(await screen.findByRole("checkbox", { name: /Invented scan/ }));
    await typeIn(/Reference number of the copy of Invented scan/, "R-1");
    await typeIn(/Copies made for this request/, "P-1{Enter}{Enter}P-2");
    await typeIn(/How they were sent/, "Post");
    await userEvent.click(screen.getByRole("button", { name: "Mark as delivered" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
        request: {
          status: "delivered",
          deliveredOn: localToday(),
          deliveredHow: "Post",
          fee: { amount: "25.00", currency: "USD" },
          copies: [
            { assetId: SCAN, reference: "R-1", note: "" },
            { assetId: null, reference: "P-1", note: "" },
            { assetId: null, reference: "P-2", note: "" },
          ],
        },
      });
    });
  });
});

describe("on a record's page", () => {
  it("the requests naming it are listed", async () => {
    fakeServer({
      [`GET /api/reproduction-requests?recordId=${MAP}`]: [200, { requests: [summary()] }],
    });
    show(<RecordRequests recordId={MAP} />);
    expect(await screen.findByRole("region", { name: "Requests for copies" })).toBeTruthy();
  });

  it("a digital file says how it was made, and is changed at the version read", async () => {
    const empty = {
      maker: "",
      makerId: null,
      capturedOn: null,
      method: null,
      reference: "",
      rightsHolder: "",
      rightsNote: "",
      note: "",
    };
    const url = `/api/records/${SCAN}/reproduction`;
    const sent = fakeServer({
      [`GET ${url}`]: [
        200,
        { reproduction: empty, version: 0, mayEdit: true, makerTitle: null, history: [] },
      ],
      [`PUT ${url}`]: [200, {}],
    });
    show(<CopyPanel recordId={SCAN} siteId={SITE_1} />);
    expect(await screen.findByText(/Nothing is said about who made this copy/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Change how this copy was made" }));
    await typeIn("Made by", "Ada");
    await typeIn(/Day it was scanned/, "2020-05-01");
    await userEvent.click(screen.getByRole("button", { name: /How it was made/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Scan" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        reproduction: { ...empty, maker: "Ada", capturedOn: "2020-05-01", method: "scan" },
        expectedVersion: 0,
      });
    });
  });

  it("a digital file's details changed by someone else meanwhile are never saved over (S-1969)", async () => {
    const url = `/api/records/${SCAN}/reproduction`;
    const details = {
      maker: "",
      makerId: null,
      capturedOn: null,
      method: null,
      reference: "",
      rightsHolder: "",
      rightsNote: "",
      note: "",
    };
    let version = 1;
    const sent = fakeServer({
      [`GET ${url}`]: () => [
        200,
        { reproduction: details, version, mayEdit: true, makerTitle: null, history: [] },
      ],
      [`PUT ${url}`]: [412, { error: "version_conflict" }],
    });
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queries}>
        <CopyPanel recordId={SCAN} siteId={SITE_1} />
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Change how this copy was made" }),
    );
    version = 2;
    await act(() => queries.invalidateQueries());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ expectedVersion: 1 });
    });
  });
});
