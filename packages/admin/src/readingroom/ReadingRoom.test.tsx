// @vitest-environment jsdom
// The Researchers and Checkouts screens (T-198e): the register lists names
// as text, a new researcher is sent with only what is filled in, the
// closing-time list is the "out" checkouts with a Check in step, a refusal
// is said in words, and the sidebar shows the reading room only to those the
// server lets list researchers. Every person and record here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { researcherBody } from "./ReadingRoom";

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
const R1 = "a1111111-1111-4111-8111-111111111111";
const REC = "e1111111-1111-4111-8111-111111111111";
const CO = "c1111111-1111-4111-8111-111111111111";
const view = { version: 2, researcher: { id: R1, siteId: SITE_1, name: "Pat <b>Invented</b>" } };
const row = (status: string) => ({
  checkout: { id: CO, researcherId: R1, siteId: SITE_1, recordId: REC, requestedOn: "2026-12-01" },
  recordHidden: false,
  status,
  outAt: status === "out" ? "2026-12-02T15:00:00.000Z" : null,
  returnedAt: null,
  researcherName: "Pat <b>Invented</b>",
});

describe("the reading room screens (T-198e)", () => {
  it("sends only what is filled in", () => {
    const body = researcherBody({
      siteId: SITE_1,
      name: " Pat ",
      email: "",
      phone: "",
      affiliation: "Society",
      topic: "",
      rulesAgreedOn: "",
      rulesAgreedBy: "signed",
      idChecked: false,
      note: "",
    });
    expect(body).toEqual({ siteId: SITE_1, name: "Pat", affiliation: "Society" });
  });

  it("lists researchers as text and adds one", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [200, { researchers: [view], more: false }],
      "POST /api/researchers": [201, view],
      [`GET /api/researchers/${R1}`]: [200, { researcher: view, visits: [] }],
      [`GET /api/checkouts?researcherId=${R1}`]: [200, { checkouts: [], more: false }],
    });
    const { container } = renderAt("/researchers");
    expect(await screen.findByRole("link", { name: "Pat <b>Invented</b>" })).toBeTruthy();
    expect(container.querySelector("tbody b")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add a researcher" }));
    await userEvent.type(await screen.findByLabelText(/^Name/), "Sam Invented");
    await userEvent.click(screen.getByRole("button", { name: "Add researcher" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path === "/api/researchers")).toBe(true);
    });
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({ researcher: { siteId: SITE_1, name: "Sam Invented" } });
  });

  it("shows what is out and checks it in", async () => {
    let status = "out";
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [200, { researchers: [view], more: false }],
      "GET /api/checkouts?status=out": () => [
        200,
        { checkouts: status === "out" ? [row("out")] : [], more: false },
      ],
      [`GET /api/records/${REC}`]: [200, { record: { title: "Ledger" }, version: 1 }],
      [`POST /api/checkouts/${CO}/in`]: () => {
        status = "returned";
        return [200, row("returned")];
      },
    });
    renderAt("/checkouts");
    await userEvent.click(await screen.findByRole("button", { name: /Check in/ }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === `/api/checkouts/${CO}/in`)).toBe(true);
    });
    expect(await screen.findByText("Nothing here.")).toBeTruthy();
  });

  it("says so when the person may not see researchers, and hides the sidebar links", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [403, { error: "not_permitted" }],
    });
    renderAt("/researchers");
    expect(await screen.findByText(/You may not see researchers here/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Reading room" })).toBeNull();
  });

  it("picks the record of a request by search instead of a typed ID", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [200, { researchers: [view], more: false }],
      [`GET /api/researchers/${R1}`]: [200, { researcher: view, visits: [] }],
      [`GET /api/checkouts?researcherId=${R1}`]: [200, { checkouts: [], more: false }],
      "GET /api/records?q=ledger&limit=25": [
        200,
        {
          records: [{ recordId: REC, title: "Invented <i>ledger</i>", kind: "archival_unit" }],
          next: null,
        },
      ],
      [`POST /api/researchers/${R1}/requests`]: [201, row("requested")],
    });
    const { container } = renderAt(`/researchers/${R1}`);
    await userEvent.click(await screen.findByRole("button", { name: "Enter a request" }));
    await userEvent.type(await screen.findByLabelText(/words to search for/), "ledger");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(container.querySelector("li i")).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: /Choose: Invented/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add the request" }));
    await waitFor(() => {
      expect(sent.some((x) => x.path === `/api/researchers/${R1}/requests`)).toBe(true);
    });
    expect(sent.find((x) => x.path.endsWith("/requests"))?.body).toEqual({
      request: { recordId: REC },
    });
  });

  it("lists copies made and notes more against a picked record", async () => {
    const copy = {
      copy: {
        id: "d1111111-1111-4111-8111-111111111111",
        researcherId: R1,
        siteId: SITE_1,
        recordId: REC,
        madeOn: "2026-12-02",
        method: "scan",
        madeBy: "staff",
        count: 3,
        use: "publication",
        feeAmount: "7.50",
        feeCurrency: "USD",
      },
      recordHidden: false,
      researcherName: "Pat <b>Invented</b>",
    };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [200, { researchers: [view], more: false }],
      "GET /api/copies": [200, { copies: [copy], more: false }],
      [`GET /api/records/${REC}`]: [200, { record: { title: "Ledger" }, version: 1 }],
      "GET /api/records?q=ledger&limit=25": [
        200,
        { records: [{ recordId: REC, title: "Ledger", kind: "object" }], next: null },
      ],
      [`POST /api/researchers/${R1}/copies`]: [201, copy],
    });
    const { container } = renderAt("/copies");
    expect(await screen.findByText("Scan, 3 copies, by staff")).toBeTruthy();
    expect(screen.getByText("7.50 USD")).toBeTruthy();
    expect(container.querySelector("tbody b")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Note copies made" }));
    await userEvent.type(await screen.findByLabelText(/words to search for/), "ledger");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: /Choose: Ledger/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save this entry" }));
    await waitFor(() => {
      expect(sent.some((x) => x.method === "POST")).toBe(true);
    });
    expect(sent.find((x) => x.method === "POST")?.body).toMatchObject({
      copy: { recordId: REC, method: "photo", madeBy: "researcher", count: 1 },
    });
  });

  it("shows the statistics without names", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/researchers": [200, { researchers: [view], more: false }],
      [`GET /api/reading-room/statistics?siteId=${SITE_1}&from=2026-01&to=2026-12`]: [
        200,
        {
          months: [{ month: "2026-12", visits: 4, itemsOut: 9 }],
          visits: 4,
          itemsOut: 9,
          records: [{ recordId: REC, title: "Ledger", times: 3 }],
          topics: [{ topic: "Mills <u>x</u>", researchers: 2 }],
        },
      ],
    });
    const { container } = renderAt("/reading-room/statistics");
    const from = await screen.findByLabelText(/From month/);
    await userEvent.clear(from);
    await userEvent.type(from, "2026-01");
    const to = screen.getByLabelText(/To month/);
    await userEvent.clear(to);
    await userEvent.type(to, "2026-12");
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(await screen.findByText("4 visits and 9 items out.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ledger" })).toBeTruthy();
    expect(container.querySelector("u")).toBeNull();
    expect(sent.some((x) => x.path.startsWith("/api/reading-room/statistics"))).toBe(true);
  });
});
