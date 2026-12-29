// @vitest-environment jsdom
// The smaller Spectrum gaps on screen (S-634): what a loan's items are
// already booked for, the assessment of a loan request saved with its venue,
// the page of objects due a second look, the register's deaccessions, and no
// "Approve it" for the person who proposed a treatment. All invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordTreatments } from "../conservation/Conservation";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { readBookings } from "./BookedNote";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const LOAN = "b1111111-1111-4111-8111-111111111111";
const OTHER = "b2222222-2222-4222-8222-222222222222";
const LANTERN = "e1111111-1111-4111-8111-111111111111";
const HALL = "e2222222-2222-4222-8222-222222222222";
const BORROWER = "e3333333-3333-4333-8333-333333333333";
const PROPOSER = "11111111-1111-4111-8111-111111111111";

const loan = {
  id: LOAN,
  organizationId: ORG_A,
  number: "LO-1",
  direction: "out",
  agentId: BORROWER,
  beginOn: "2999-06-01",
  endOn: "2999-10-31",
  status: "requested",
  statusOn: "2026-05-20",
  items: [{ recordId: LANTERN }],
};
const detail = {
  loan,
  version: 4,
  restricted: false,
  state: {
    loan,
    phase: "requested",
    items: [
      {
        recordId: LANTERN,
        started: null,
        ended: null,
        out: false,
        settledBy: null,
        continues: null,
        dueBack: null,
        dueMatchesLoan: true,
        movedSince: false,
      },
    ],
    unsettled: [LANTERN],
    problems: [],
  },
  fitWarnings: [],
};
const bookingsUrl = `GET /api/bookings?${new URLSearchParams({
  recordIds: LANTERN,
  from: "2999-06-01",
  to: "2999-10-31",
  except: `loan:${LOAN}`,
}).toString()}`;

describe("a loan request's assessment (S-634)", () => {
  it("warns of other bookings, and saves the venue and what was found on the loan", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      [`GET /api/loans/${LOAN}`]: () => [200, detail],
      [`GET /api/records/${LANTERN}`]: () => [200, { record: { title: "Brass lantern" } }],
      [bookingsUrl]: () => [
        200,
        {
          bookings: [
            {
              recordId: LANTERN,
              kind: "exhibition",
              from: "2999-07-01",
              until: null,
              detail: { id: OTHER, number: "EX-9", title: "Invented light" },
            },
            {
              recordId: LANTERN,
              kind: "use",
              from: "2999-08-01",
              until: "2999-08-01",
              detail: null,
            },
            // On show until a day, with no opening day given yet (S-1976).
            {
              recordId: LANTERN,
              kind: "exhibition",
              from: null,
              until: "2999-09-30",
              detail: null,
            },
          ],
        },
      ],
      "GET /api/records?q=hall&*": () => [
        200,
        {
          records: [
            { recordId: HALL, title: "Invented Harbor Hall", kind: "place" },
            { recordId: OTHER, title: "Invented hall mirror", kind: "object" },
          ],
        },
      ],
      [`PUT /api/loans/${LOAN}`]: () => [200, detail],
    });
    renderAt(`/loans/${LOAN}`);
    expect(await screen.findByText("Already booked on these days")).toBeTruthy();
    expect(
      await screen.findByText(/Brass lantern: in an exhibition, from 2999-07-01, no end yet/),
    ).toBeTruthy();
    expect(screen.getByText(/Brass lantern: in an exhibition, until 2999-09-30/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "EX-9 Invented light" }).getAttribute("href")).toBe(
      `/exhibitions/${OTHER}`,
    );
    expect(screen.getByText(/Brass lantern: a use of the collection, 2999-08-01/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Assess the request" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Find the venue among your places" }),
      "hall{Enter}",
    );
    await user.click(await screen.findByRole("button", { name: "Choose Invented Harbor Hall" }));
    expect(screen.queryByRole("button", { name: /mirror/ })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Its facilities" }), "Locked cases.");
    const save = screen.getByRole("button", { name: "Save the assessment" });
    // Something found needs someone who found it.
    expect(save.hasAttribute("disabled")).toBe(true);
    await user.type(screen.getByRole("textbox", { name: "Assessed by" }), "Ada Invented");
    fireEvent.change(screen.getByLabelText("Assessed on"), { target: { value: "2026-05-25" } });
    await user.click(save);
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect((put?.body as { loan: unknown }).loan).toMatchObject({
      number: "LO-1",
      status: "requested",
      venueId: HALL,
      assessment: {
        assessedBy: "Ada Invented",
        assessedOn: "2026-05-25",
        facilities: "Locked cases.",
      },
    });
  });
});

describe("the booking check's question (S-634)", () => {
  it("asks about at most 100 objects at a time", async () => {
    const asked: number[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input), "http://x.test");
      asked.push((url.searchParams.get("recordIds") ?? "").split(",").length);
      return Promise.resolve(
        new Response(JSON.stringify({ bookings: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    await readBookings(
      Array.from({ length: 205 }, (_, i) => String(i)),
      "2026-01-01",
      "2026-01-02",
    );
    expect(asked).toEqual([100, 100, 5]);
  });
});

describe("the page of objects due a second look (S-634)", () => {
  const treatments = [
    {
      treatmentId: OTHER,
      recordId: LANTERN,
      siteId: SITE_1,
      title: "Brass lantern",
      status: "completed",
      recallOn: "2026-01-05",
      past: true,
    },
  ];

  it("lists treatments and valuations, each opening its object", async () => {
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/care-due?withinDays=90": () => [
        200,
        {
          today: "2026-12-23",
          treatments,
          valuations: [
            {
              recordId: HALL,
              siteId: SITE_1,
              title: "Invented clock",
              valuedOn: "2021-01-05",
              revalueOn: "2027-01-05",
              past: false,
            },
          ],
          more: false,
        },
      ],
    });
    renderAt("/storage/care-due");
    const link = await screen.findByRole("link", { name: "Brass lantern" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${LANTERN}`);
    expect(screen.getByText("Past its day")).toBeTruthy();
    const values = screen.getByRole("region", { name: "Objects to value again" });
    expect(within(values).getByRole("link", { name: "Invented clock" })).toBeTruthy();
    expect(within(values).queryByText("Past its day")).toBeNull();
  });

  it("says nothing of valuations to people without Finances", async () => {
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/care-due?withinDays=90": () => [
        200,
        { today: "2026-12-23", treatments: [], valuations: null, more: false },
      ],
    });
    renderAt("/storage/care-due");
    expect(await screen.findByText("No treatments are due a second look.")).toBeTruthy();
    expect(screen.queryByText("Objects to value again")).toBeNull();
  });
});

describe("approving a treatment (S-634)", () => {
  it("is offered to someone else, never to the one who proposed it", async () => {
    fakeServer({
      [`GET /api/records/${LANTERN}/treatments`]: () => [
        200,
        {
          treatments: [
            {
              treatment: {
                id: OTHER,
                recordId: LANTERN,
                status: "proposed",
                proposedOn: "2026-11-02",
                proposedBy: PROPOSER,
                proposal: "An invented crack.",
              },
              version: 1,
              costHidden: false,
              savedBy: PROPOSER,
              savedAt: "2026-11-02T10:00:00.000Z",
            },
          ],
        },
      ],
    });
    const show = (userId: string) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <RecordTreatments recordId={LANTERN} canEdit canPublish userId={userId} />
        </QueryClientProvider>,
      );
    show(PROPOSER);
    expect(await screen.findByText(/You proposed this treatment/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve it" })).toBeNull();
    cleanup();
    show(BORROWER);
    expect(await screen.findByRole("button", { name: "Approve it" })).toBeTruthy();
    expect(screen.queryByText(/You proposed this treatment/)).toBeNull();
  });
});
