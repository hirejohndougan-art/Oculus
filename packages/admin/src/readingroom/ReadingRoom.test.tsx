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
});
