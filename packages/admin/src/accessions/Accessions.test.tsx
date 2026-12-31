// @vitest-environment jsdom
// Accessions, deeds and donors in the admin (T-073b, D-156): the list a page
// at a time; logging an accession; the server's problems beside the fields;
// a stale version said in words; the offer to withdraw records a save holds
// back, only when there are some and only when chosen; the sidebar's links
// only for people with Donor relations; a donor's contact details first
// saved with If-None-Match, then with If-Match, and removed after asking.
// Every person, donor and record here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  me,
  openArea,
  ORG_A,
  renderAt,
  SITE_1,
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Route = Reply | ((sent: Sent) => Reply);

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const ACC_1 = "a1111111-1111-4111-8111-111111111111";
const ACC_2 = "a2222222-2222-4222-8222-222222222222";
const ACC_NEW = "a3333333-3333-4333-8333-333333333333";
const DONOR = "d1111111-1111-4111-8111-111111111111";
const DONOR_2 = "d2222222-2222-4222-8222-222222222222";
const REC_1 = "e1111111-1111-4111-8111-111111111111";
const REC_2 = "e2222222-2222-4222-8222-222222222222";

function accession(id: string, number: string, change: Record<string, unknown> = {}) {
  return {
    id,
    organizationId: ORG_A,
    number: { type: "accession_number", value: number },
    sourceAgent: { recordId: DONOR, label: "Invented Family" },
    receivedOn: "2026-10-01",
    method: "gift",
    materials: "Invented letters and photographs",
    deedStatus: "signed",
    records: [
      { recordId: REC_1, label: "Invented lantern" },
      { recordId: REC_2, label: "Invented kettle" },
    ],
    ...change,
  };
}

function view(acc: ReturnType<typeof accession>, version = 3) {
  return {
    accession: acc,
    version,
    createdAt: "2026-10-01T12:00:00.000Z",
    updatedAt: "2026-10-02T12:00:00.000Z",
  };
}

function server(routes: Record<string, Route>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/donors": DONORS,
    ...routes,
  });
}

const DONORS: Reply = [
  200,
  {
    donors: [
      {
        agentId: DONOR,
        label: "Invented Family",
        accessions: 1,
        lastReceivedOn: "2026-10-01",
        hasContact: false,
      },
    ],
    complete: true,
  },
];

const FIRST_PAGE: Reply = [200, { accessions: [view(accession(ACC_1, "2026.014"))], next: ACC_1 }];

describe("the Accessions list", () => {
  it("lists a page and shows more", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/accessions?before=${ACC_1}`]: [
        200,
        {
          accessions: [
            view(
              accession(ACC_2, "2025.040", {
                sourceAgent: { recordId: DONOR_2, label: "Invented Estate" },
                deedStatus: "sent",
              }),
            ),
          ],
          next: null,
        },
      ],
    });
    renderAt("/accessions");
    const table = await screen.findByRole("table", { name: "Accessions, newest first" });
    expect(within(table).getByRole("link", { name: "2026.014" }).getAttribute("href")).toBe(
      `/accessions/${ACC_1}`,
    );
    expect(within(table).getByText("Signed")).toBeTruthy();
    expect(within(table).queryByText("2025.040")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show more accessions" }));
    expect(await within(table).findByRole("link", { name: "2025.040" })).toBeTruthy();
    expect(within(table).getByText("Sent for signature")).toBeTruthy();
    expect(within(table).getByText("Invented Estate")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Show more accessions" })).toBeNull();
    });
    expect(sent.some((s) => s.path === `/api/accessions?before=${ACC_1}`)).toBe(true);
  });

  it("tells someone without Donor relations, and gives no sidebar links", async () => {
    server({ "GET /api/accessions": [403, { error: "not_permitted" }] });
    renderAt("/accessions");
    expect(await screen.findByText(/Only people with the Donor relations role/)).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).queryByRole("link", { name: "Accessions" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Deeds" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Donors" })).toBeNull();
  });

  it("gives the Gifts and donors tabs to people with Donor relations", async () => {
    server({ "GET /api/accessions": FIRST_PAGE });
    renderAt(`/sites/${SITE_1}`);
    // The tabs of the sidebar's Gifts and donors (T-204a).
    const links = await openArea("Gifts and donors");
    expect(within(links).getByRole("link", { name: "Accessions" }).getAttribute("href")).toBe(
      "/accessions",
    );
    expect(within(links).getByRole("link", { name: "Deeds" }).getAttribute("href")).toBe("/deeds");
    // Signed forms (T-067f3) and Donor links (T-067d2), beside Deeds.
    expect(within(links).getByRole("link", { name: "Signed forms" }).getAttribute("href")).toBe(
      "/signed-forms",
    );
    expect(within(links).getByRole("link", { name: "Donor links" }).getAttribute("href")).toBe(
      "/donor-links",
    );
    expect(within(links).getByRole("link", { name: "Donors" }).getAttribute("href")).toBe(
      "/donors",
    );
  });
});

describe("logging and changing an accession", () => {
  it("logs one, and offers no withdrawal when nothing is held back", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/identifier-types": [
        200,
        {
          identifierTypes: [
            { type: { key: "object_number", label: "Object number", public: true }, tag: "a" },
            { type: { key: "accession_number", label: "Accession number" }, tag: "b" },
          ],
        },
      ],
      "POST /api/accessions": (s) => [
        201,
        {
          ...view(
            {
              ...(s.body as { accession: ReturnType<typeof accession> }).accession,
              id: ACC_NEW,
              organizationId: ORG_A,
            },
            1,
          ),
          nowHeld: [],
        },
      ],
      [`GET /api/accessions/${ACC_NEW}`]: [200, view(accession(ACC_NEW, "2026.015"), 1)],
    });
    const { router } = renderAt("/accessions/new");
    expect(await screen.findByRole("heading", { level: 1, name: "Log an accession" })).toBeTruthy();
    // A donor who has given before fills in the name and record.
    const before = await screen.findByLabelText("Someone who has given before");
    await userEvent.selectOptions(before, DONOR);
    expect(screen.getByLabelText<HTMLInputElement>(/^Donor's name/).value).toBe("Invented Family");
    // Their record goes with the name: nobody types its ID (S-3710).
    expect(screen.getByText("Kept with this donor's record in Names and places.")).toBeTruthy();
    // Only staff-only identifier types number an accession.
    const type = screen.getByLabelText<HTMLSelectElement>("Number type");
    expect([...type.options].map((o) => o.value)).toEqual(["accession_number"]);
    await userEvent.type(screen.getByLabelText(/^Accession number/), "2026.015");
    await userEvent.type(screen.getByLabelText(/^Date received/), "2026-11-20");
    await userEvent.selectOptions(screen.getByLabelText("How it was acquired"), "bequest");
    await userEvent.type(
      screen.getByLabelText(/^Description of the materials/),
      "Invented diaries, one box",
    );
    await userEvent.selectOptions(screen.getByLabelText("Access restriction"), "closed_until");
    await userEvent.type(screen.getByLabelText(/^Closed until/), "2030-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Add a record by its ID" }));
    await userEvent.type(screen.getByLabelText("Record 1 ID"), REC_1);
    await userEvent.type(screen.getByLabelText("Record 1 name"), "Invented lantern");
    await userEvent.click(screen.getByRole("button", { name: "Save accession" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/accessions/${ACC_NEW}`);
    });
    expect(await screen.findByText("The accession is logged.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/accessions");
    expect(post?.body).toEqual({
      accession: {
        number: { type: "accession_number", value: "2026.015" },
        sourceAgent: { recordId: DONOR, label: "Invented Family" },
        receivedOn: "2026-11-20",
        method: "bequest",
        materials: "Invented diaries, one box",
        deedStatus: "missing",
        accessRestriction: { kind: "closed_until", until: "2030-01-01" },
        records: [{ recordId: REC_1, label: "Invented lantern" }],
      },
    });
    expect(screen.queryByRole("heading", { name: /held back now/ })).toBeNull();
    expect(sent.some((s) => s.path.endsWith("/withdraw"))).toBe(false);
  });

  it("shows the server's problems beside the fields and in a summary", async () => {
    server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/accessions/${ACC_1}`]: [200, view(accession(ACC_1, "2026.014"))],
      [`PUT /api/accessions/${ACC_1}`]: [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["receivedOn"],
              code: "invalid_date",
              message: "receivedOn must be a day written YYYY-MM-DD.",
            },
            {
              path: ["number", "value"],
              code: "duplicate_number",
              message: "Another accession already has this number.",
            },
          ],
        },
      ],
    });
    renderAt(`/accessions/${ACC_1}`);
    const received = await screen.findByLabelText(/^Date received/);
    await userEvent.clear(received);
    await userEvent.type(received, "1 Oct");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const summary = await screen.findByRole("list", { name: "Problems" });
    expect(within(summary).getAllByRole("listitem")).toHaveLength(2);
    await waitFor(() => {
      expect(received.getAttribute("aria-invalid")).toBe("true");
    });
    const number = screen.getByLabelText(/^Accession number/);
    expect(number.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText("Another accession already has this number.")).toHaveLength(2);
  });

  it("says when someone else changed it, and overwrites nothing", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/accessions/${ACC_1}`]: [200, view(accession(ACC_1, "2026.014"), 3)],
      [`PUT /api/accessions/${ACC_1}`]: [
        412,
        {
          error: "version_conflict",
          issues: [
            { path: ["options", "expectedVersion"], code: "version_conflict", message: "Stale." },
          ],
        },
      ],
    });
    renderAt(`/accessions/${ACC_1}`);
    await userEvent.type(await screen.findByLabelText("Note"), "Invented note");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/Someone else changed this accession since you opened it/),
    ).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    // The whole accession again, without its ID and organization.
    expect(put?.body).toMatchObject({ accession: { note: "Invented note" } });
    expect((put?.body as { accession: Record<string, unknown> }).accession.id).toBeUndefined();
    expect(screen.getByRole("button", { name: "Reload the latest version" })).toBeTruthy();
  });

  it("offers to withdraw the records a save holds back, and withdraws only the one chosen", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/accessions/${ACC_1}`]: [200, view(accession(ACC_1, "2026.014"), 3)],
      [`PUT /api/accessions/${ACC_1}`]: [
        200,
        {
          ...view(accession(ACC_1, "2026.014", { deedStatus: "missing" }), 4),
          nowHeld: [REC_1, REC_2],
        },
      ],
      [`GET /api/records/${REC_1}`]: [
        200,
        { record: { id: REC_1 }, version: 7, state: "published", can: {}, inherited: [] },
      ],
      [`POST /api/records/${REC_1}/withdraw`]: [
        200,
        { state: "withdrawn", version: 8, actor: "x", recordedAt: "2026-11-30T12:00:00.000Z" },
      ],
    });
    renderAt(`/accessions/${ACC_1}`);
    await userEvent.selectOptions(await screen.findByLabelText("Deed status"), "missing");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const offer = await screen.findByRole("region", {
      name: "2 published records are held back now",
    });
    expect(within(offer).getByText("Invented lantern")).toBeTruthy();
    expect(within(offer).getByText("Invented kettle")).toBeTruthy();
    // Offered, not done.
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
    expect(within(offer).getByRole("button", { name: "Withdraw all 2" })).toBeTruthy();

    await userEvent.click(within(offer).getByRole("button", { name: "Withdraw Invented lantern" }));
    expect(await within(offer).findByText("Withdrawn: it is unpublished now.")).toBeTruthy();
    const withdraw = sent.find((s) => s.path === `/api/records/${REC_1}/withdraw`);
    expect(withdraw?.method).toBe("POST");
    expect(withdraw?.headers["if-match"]).toBe('"v7"');
    expect(sent.some((s) => s.path.startsWith(`/api/records/${REC_2}`))).toBe(false);
    expect(within(offer).getByRole("button", { name: "Withdraw Invented kettle" })).toBeTruthy();
  });

  it("offers the withdrawal on the new accession's page when logging one holds records back", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      "POST /api/accessions": [
        201,
        { ...view(accession(ACC_NEW, "2026.015", { deedStatus: "missing" }), 1), nowHeld: [REC_1] },
      ],
      [`GET /api/accessions/${ACC_NEW}`]: [
        200,
        view(accession(ACC_NEW, "2026.015", { deedStatus: "missing" }), 1),
      ],
    });
    const { router } = renderAt("/accessions/new");
    await userEvent.click(await screen.findByRole("button", { name: "Save accession" }));
    const offer = await screen.findByRole("region", {
      name: "1 published record is held back now",
    });
    expect(within(offer).getByRole("button", { name: "Withdraw Invented lantern" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/accessions/${ACC_NEW}`);
    // Handed over once: the page's own state is cleared.
    await waitFor(() => {
      expect(router.state.location.state).toBeNull();
    });
    expect(
      screen.getByRole("region", { name: "1 published record is held back now" }),
    ).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
  });

  it("says why a record wasn't withdrawn for someone who may not publish", async () => {
    server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/accessions/${ACC_1}`]: [200, view(accession(ACC_1, "2026.014"), 3)],
      [`PUT /api/accessions/${ACC_1}`]: [
        200,
        { ...view(accession(ACC_1, "2026.014"), 4), nowHeld: [REC_1] },
      ],
      [`GET /api/records/${REC_1}`]: [
        200,
        { record: { id: REC_1 }, version: 7, state: "published", can: {}, inherited: [] },
      ],
      [`POST /api/records/${REC_1}/withdraw`]: [403, { error: "not_permitted" }],
    });
    renderAt(`/accessions/${ACC_1}`);
    await userEvent.click(await screen.findByRole("button", { name: "Save changes" }));
    const offer = await screen.findByRole("region", {
      name: "1 published record is held back now",
    });
    expect(within(offer).queryByRole("button", { name: /Withdraw all/ })).toBeNull();
    await userEvent.click(within(offer).getByRole("button", { name: "Withdraw Invented lantern" }));
    expect(await within(offer).findByText(/You may not unpublish records/)).toBeTruthy();
  });
});

describe("a donor's contact details", () => {
  it("saves them first with If-None-Match, then with If-Match, and removes them after asking", async () => {
    let version = 0;
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/donors/${DONOR}/contact`]: [404, { error: "not_found" }],
      [`PUT /api/donors/${DONOR}/contact`]: (s) => {
        version += 1;
        return [
          version === 1 ? 201 : 200,
          {
            contact: { agentId: DONOR, ...(s.body as { contact: object }).contact },
            version,
            updatedAt: "2026-11-30T12:00:00.000Z",
          },
        ];
      },
      [`DELETE /api/donors/${DONOR}/contact`]: [200, { deleted: true }],
    });
    renderAt(`/donors/${DONOR}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Invented Family" })).toBeTruthy();
    expect(screen.getByText("No contact details are saved for this donor yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove contact details" })).toBeNull();
    await userEvent.type(screen.getByLabelText("Email"), "family@example.org");
    await userEvent.click(screen.getByRole("button", { name: "Save contact details" }));
    expect(await screen.findByText("The contact details are saved.")).toBeTruthy();
    const puts = () => sent.filter((s) => s.method === "PUT");
    expect(puts()[0]?.headers["if-none-match"]).toBe("*");
    expect(puts()[0]?.headers["if-match"]).toBeUndefined();
    expect(puts()[0]?.body).toEqual({ contact: { email: "family@example.org" } });

    await userEvent.type(screen.getByLabelText("Phone"), "555-0100");
    await userEvent.click(screen.getByRole("button", { name: "Save contact details" }));
    await waitFor(() => {
      expect(puts()).toHaveLength(2);
    });
    expect(puts()[1]?.headers["if-match"]).toBe('"v1"');
    expect(puts()[1]?.headers["if-none-match"]).toBeUndefined();
    expect(puts()[1]?.body).toEqual({
      contact: { email: "family@example.org", phone: "555-0100" },
    });

    await userEvent.click(await screen.findByRole("button", { name: "Remove contact details" }));
    // Asked first: nothing is removed yet.
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Remove the contact details" }));
    expect(await screen.findByText("The contact details are removed.")).toBeTruthy();
    const del = sent.find((s) => s.method === "DELETE");
    expect(del?.path).toBe(`/api/donors/${DONOR}/contact`);
    expect(del?.headers["if-match"]).toBe('"v2"');
    expect(screen.getByLabelText<HTMLInputElement>("Email").value).toBe("");
  });

  it("lists a donor's accessions however old, with their letters (S-1795)", async () => {
    server({
      // The newest accessions are other people's.
      "GET /api/accessions": [
        200,
        {
          accessions: [
            view(
              accession(ACC_1, "2026.014", {
                sourceAgent: { recordId: DONOR_2, label: "Invented Estate" },
              }),
            ),
          ],
          next: ACC_1,
        },
      ],
      [`GET /api/accessions?donor=${DONOR}`]: [
        200,
        { accessions: [view(accession(ACC_2, "1988.003"))], next: null },
      ],
      [`GET /api/donors/${DONOR}/contact`]: [404, { error: "not_found" }],
    });
    renderAt(`/donors/${DONOR}`);
    expect(await screen.findByRole("link", { name: "1988.003" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Thank-you letter for 1988.003" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "2026.014" })).toBeNull();
  });

  it("never saves over details someone else saved while they were being typed (S-1796)", async () => {
    let served = 0;
    const theirs = {
      contact: { agentId: DONOR, email: "new@example.org" },
      version: 2,
      updatedAt: "2026-11-30T12:00:00.000Z",
    };
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      [`GET /api/donors/${DONOR}/contact`]: () => {
        served += 1;
        return served === 1
          ? [200, { ...theirs, contact: { agentId: DONOR, email: "old@example.org" }, version: 1 }]
          : [200, theirs];
      },
      [`PUT /api/donors/${DONOR}/contact`]: [412, { error: "version_conflict" }],
    });
    const { queries } = renderAt(`/donors/${DONOR}`);
    await userEvent.type(await screen.findByLabelText("Phone"), "555-0100");
    // The screen's own copy is read again (another screen of it opened).
    await queries.invalidateQueries({ queryKey: ["donor-contact", DONOR] });
    expect(served).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "Save contact details" }));
    expect(await screen.findByText(/Someone else changed these contact details/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.headers["if-match"]).toBe('"v1"');
  });

  it("lists donors from the donor list route, not only the accessions loaded (T-073c1)", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/donors": [
        200,
        {
          donors: [
            {
              agentId: DONOR,
              label: "Invented Family",
              accessions: 1,
              lastReceivedOn: "2026-10-01",
              hasContact: false,
            },
            {
              agentId: DONOR_2,
              label: "Invented Estate",
              accessions: 0,
              lastReceivedOn: null,
              hasContact: true,
            },
          ],
          complete: false,
        },
      ],
    });
    renderAt("/donors");
    const table = await screen.findByRole("table", { name: "Donors, latest gift first" });
    expect(within(table).getByRole("link", { name: "Invented Family" }).getAttribute("href")).toBe(
      `/donors/${DONOR}`,
    );
    // Not among the accessions loaded: still listed, from the route.
    const estate = within(table).getByRole("link", { name: "Invented Estate" }).closest("tr");
    expect(estate?.textContent).toContain("None yet");
    expect(estate?.textContent).toContain("Saved");
    expect(screen.getByText(/those who gave longest ago\s+may be missing here/)).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/donors")).toBe(true);
  });

  it("says when the person doesn't work with donors", async () => {
    server({ "GET /api/donors": [403, { error: "not_permitted" }] });
    renderAt("/donors");
    expect(await screen.findByText(/Donor relations/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("deeds of gift", () => {
  it("lists those waiting for a deed first, and shows one deed's files and history", async () => {
    server({
      "GET /api/accessions": [
        200,
        {
          accessions: [
            view(accession(ACC_1, "2026.014")),
            view(accession(ACC_2, "2025.040", { deedStatus: "missing" })),
          ],
          next: null,
        },
      ],
      [`GET /api/accessions/${ACC_2}`]: [
        200,
        view(accession(ACC_2, "2025.040", { deedStatus: "missing" })),
      ],
      [`GET /api/accessions/${ACC_2}/files`]: [
        200,
        {
          files: [
            {
              id: "f1111111-1111-4111-8111-111111111111",
              name: "invented-deed.pdf",
              size: 2048,
              mediaType: "application/pdf",
              createdAt: "2026-11-01T12:00:00.000Z",
              scan: "clean",
            },
          ],
          maxFileBytes: null,
        },
      ],
      [`GET /api/accessions/${ACC_2}/deed-history`]: [
        200,
        {
          events: [
            {
              accessionVersion: 1,
              fromStatus: null,
              toStatus: "missing",
              signedOn: null,
              recordedBy: "u",
              recordedByName: "Ada Invented",
              recordedAt: "2026-11-01T12:00:00.000Z",
            },
          ],
        },
      ],
    });
    renderAt("/deeds");
    expect(await screen.findByText(/1 accession is missing a signed deed/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Deeds, those still waiting first" });
    const links = within(table).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["2025.040", "2026.014"]);
    await userEvent.click(within(table).getByRole("link", { name: "2025.040" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Deed of gift for 2025.040" }),
    ).toBeTruthy();
    const download = await screen.findByRole("link", { name: "Download invented-deed.pdf" });
    expect(download.getAttribute("href")).toBe(
      `/api/accessions/${ACC_2}/files/f1111111-1111-4111-8111-111111111111/content`,
    );
    expect(await screen.findByText(/Logged as Deed missing/)).toBeTruthy();
  });
});

describe("deeds still waiting (S-1795)", () => {
  it("are listed however old the accession is", async () => {
    server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/accessions?deed=waiting": [
        200,
        {
          accessions: [view(accession(ACC_2, "1988.003", { deedStatus: "missing" }))],
          next: null,
        },
      ],
    });
    renderAt("/deeds");
    expect(await screen.findByText(/1 accession is missing a signed deed/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Deeds, those still waiting first" });
    expect(
      within(table)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["1988.003", "2026.014"]);
  });
});

describe("finding the donor and records in the catalog (T-073c1)", () => {
  const AGENT = "c1111111-1111-4111-8111-111111111111";
  const hit = (recordId: string, title: string, kind: string) => ({
    recordId,
    title,
    kind,
    recordTypeKey: null,
    siteId: SITE_1,
    state: "draft",
    version: 1,
    updatedAt: "2026-11-01T12:00:00.000Z",
  });

  const recordSearchButton = () => {
    const button = screen.getAllByRole("button", { name: "Search" })[1];
    if (button === undefined) throw new Error("No second Search button");
    return button;
  };

  it("fills in the donor and adds records, and Enter searches without saving", async () => {
    const sent = server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/identifier-types": [200, { identifierTypes: [] }],
      // Each search asks the server for its own kinds (S-1793).
      "GET /api/records?q=Invented&kind=agent&limit=25": [
        200,
        { records: [hit(AGENT, "Invented Wexley family", "agent")], next: null },
      ],
      "GET /api/records?q=Invented&kind=object%2Carchival_unit%2Cdigital_asset%2Cplace%2Cevent&limit=25":
        [
          200,
          {
            records: [
              hit(REC_1, "Invented lantern", "object"),
              hit(REC_2, "Invented kettle", "object"),
            ],
            next: null,
          },
        ],
      "GET /api/records?q=Nothing&*": [200, { records: [], next: null }],
    });
    renderAt("/accessions/new");
    const donorSearch = await screen.findByLabelText("Find the donor in the catalog");
    await userEvent.type(donorSearch, "Invented{Enter}");
    // Only agents are offered for the donor.
    const donorResults = await screen.findByRole("list", {
      name: "Results: Find the donor in the catalog",
    });
    expect(within(donorResults).getAllByRole("button")).toHaveLength(1);
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await userEvent.click(
      within(donorResults).getByRole("button", { name: "Choose Invented Wexley family" }),
    );
    expect(screen.getByLabelText<HTMLInputElement>(/^Donor's name/).value).toBe(
      "Invented Wexley family",
    );
    expect(screen.getByText("Kept with this donor's record in Names and places.")).toBeTruthy();

    const recordSearch = screen.getByLabelText("Find a record cataloged from it");
    await userEvent.type(recordSearch, "Invented");
    await userEvent.click(recordSearchButton());
    const recordResults = await screen.findByRole("list", {
      name: "Results: Find a record cataloged from it",
    });
    // Agents are not offered as records.
    expect(within(recordResults).queryByRole("button", { name: /Wexley/ })).toBeNull();
    await userEvent.click(
      within(recordResults).getByRole("button", { name: "Add Invented lantern" }),
    );
    expect(screen.getByLabelText<HTMLInputElement>("Record 1 ID").value).toBe(REC_1);
    expect(screen.getByLabelText<HTMLInputElement>("Record 1 name").value).toBe("Invented lantern");
    // The same record twice is added once.
    await userEvent.click(recordSearchButton());
    await userEvent.click(await screen.findByRole("button", { name: "Add Invented lantern" }));
    expect(screen.queryByLabelText("Record 2 ID")).toBeNull();

    await userEvent.clear(recordSearch);
    await userEvent.type(recordSearch, "Nothing{Enter}");
    expect(await screen.findByText("Nothing found for “Nothing”.")).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });
});

describe("leaving the accession form without saving (T-073c2)", () => {
  const back = () => screen.getByRole("link", { name: "Back to Accessions" });

  it("asks before leaving with unsaved changes, and not once they are saved", async () => {
    const saved = view(accession(ACC_1, "2026.014", { note: "Invented note" }), 4);
    server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/identifier-types": [200, { identifierTypes: [] }],
      [`GET /api/accessions/${ACC_1}`]: [200, view(accession(ACC_1, "2026.014"))],
      [`PUT /api/accessions/${ACC_1}`]: [200, { ...saved, nowHeld: [] }],
    });
    const { router } = renderAt(`/accessions/${ACC_1}`);
    await screen.findByLabelText<HTMLInputElement>("Note");
    // Nothing changed: leaving doesn't ask.
    await userEvent.click(back());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/accessions");
    });

    await router.navigate(`/accessions/${ACC_1}`);
    await userEvent.type(await screen.findByLabelText("Note"), "Invented note");
    await userEvent.click(back());
    const dialog = await screen.findByRole("region", { name: "Leave without saving?" });
    expect(document.activeElement).toBe(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Stay on this accession" }));
    expect(router.state.location.pathname).toBe(`/accessions/${ACC_1}`);
    expect(screen.getByLabelText<HTMLInputElement>("Note").value).toBe("Invented note");

    // Saved: leaving no longer asks.
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    await userEvent.click(back());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/accessions");
    });
  });

  it("leaves and discards when asked to", async () => {
    server({
      "GET /api/accessions": FIRST_PAGE,
      "GET /api/identifier-types": [200, { identifierTypes: [] }],
    });
    const { router } = renderAt("/accessions/new");
    await userEvent.type(await screen.findByLabelText(/^Accession number/), "2026.099");
    await userEvent.click(back());
    const dialog = await screen.findByRole("region", { name: "Leave without saving?" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Leave and discard my changes" }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/accessions");
    });
  });
});

describe("filtering the Accessions list (T-073c2)", () => {
  it("narrows the accessions loaded by words, deed status and method", async () => {
    server({
      "GET /api/accessions": [
        200,
        {
          accessions: [
            view(accession(ACC_1, "2026.014")),
            view(
              accession(ACC_2, "2025.040", {
                sourceAgent: { recordId: DONOR_2, label: "Invented Estate" },
                deedStatus: "missing",
                method: "purchase",
                materials: "Invented maps",
              }),
            ),
          ],
          next: ACC_2,
        },
      ],
    });
    renderAt("/accessions");
    const table = await screen.findByRole("table", { name: "Accessions, newest first" });
    expect(within(table).getAllByRole("link")).toHaveLength(2);

    const words = screen.getByLabelText("Number, donor or materials");
    await userEvent.type(words, "estate MAPS");
    expect(
      within(table)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["2025.040"]);
    expect(screen.getByText(/1 of the 2 accessions loaded match\./)).toBeTruthy();
    expect(screen.getByText(/Show more to look through older ones too/)).toBeTruthy();

    await userEvent.clear(words);
    await userEvent.click(screen.getByRole("button", { name: /Deed of gift/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Signed" }));
    expect(
      within(table)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["2026.014"]);

    await userEvent.click(screen.getByRole("button", { name: /How it was acquired/ }));
    await userEvent.click(await screen.findByRole("option", { name: /^Purchase/ }));
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("No accessions loaded match these filters.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      within(await screen.findByRole("table", { name: "Accessions, newest first" })).getAllByRole(
        "link",
      ),
    ).toHaveLength(2);
  });
});
