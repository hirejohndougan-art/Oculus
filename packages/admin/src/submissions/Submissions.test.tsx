// @vitest-environment jsdom
// A site's Public submissions (T-088h3a): the sidebar link only for the
// site's managers; the new ones listed with their answers as text under the
// forms' labels; the status filter; "Show more"; marking read, archived and
// new again; a screen that says who may read them. Every name, address and
// message is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { likelyResearcher } from "./ResearchRequest";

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
const BASE = `/api/sites/${SITE_1}/submissions`;
const PAGE = `/sites/${SITE_1}/submissions`;

const CONTACT = {
  id: "11111111-1111-4111-8111-111111111111",
  pageId: "22222222-2222-4222-8222-222222222222",
  kind: "contact",
  answers: {
    name: "Invented Visitor",
    email: "visitor@example.org",
    phone: "+1 555 0158",
    message: "Do you hold the <mill> ledgers?\nThe 1890s ones.",
  },
  receivedAt: "2026-11-30T10:05:00.123456Z",
  status: "new",
  statusChangedAt: null,
};
const RESEARCH = {
  ...CONTACT,
  id: "33333333-3333-4333-8333-333333333333",
  kind: "research_request",
  answers: {
    name: "Invented Researcher",
    email: "researcher@example.org",
    topic: "The invented mill",
    details: "Photographs of the mill race.",
  },
};
const BROKEN = { ...CONTACT, id: "44444444-4444-4444-8444-444444444444", answers: undefined };

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...routes,
  });
}

describe("Public submissions (T-088h3a)", () => {
  it("is linked for the site's managers, and lists the new ones as text", async () => {
    server({
      [`GET ${BASE}?limit=25&status=new`]: [
        200,
        { submissions: [CONTACT, RESEARCH, BROKEN], next: null },
      ],
    });
    renderAt(PAGE);
    const nav = await screen.findByRole("navigation", { name: "Public site" });
    expect(await within(nav).findByRole("link", { name: "Public submissions" })).toBeTruthy();
    const [card] = await screen.findAllByRole("listitem", { name: /Contact form/ });
    if (card === undefined) throw new Error("no card");
    expect(within(card).getByText("Invented Visitor")).toBeTruthy();
    expect(within(card).getByText("visitor@example.org")).toBeTruthy();
    expect(within(card).getByText("+1 555 0158")).toBeTruthy();
    // The message as text, markup and line breaks kept as written.
    const message = within(card).getByText(/Do you hold the <mill> ledgers\?/);
    expect(message.textContent).toBe("Do you hold the <mill> ledgers?\nThe 1890s ones.");
    expect(document.querySelector("mill")).toBeNull();
    const research = screen.getByRole("listitem", { name: /Research request/ });
    expect(within(research).getByText("What they are researching")).toBeTruthy();
    expect(within(research).getByText("The invented mill")).toBeTruthy();
    expect(screen.getByText(/can't be shown: what was stored no longer passes/)).toBeTruthy();
  });

  it("filters by status, and shows more", async () => {
    const sent = server({
      [`GET ${BASE}?limit=25&status=new`]: [200, { submissions: [], next: null }],
      [`GET ${BASE}?limit=25`]: [
        200,
        { submissions: [CONTACT], next: "2026-11-30T10:05:00.123456Z~x" },
      ],
      [`GET ${BASE}?limit=25&before=2026-11-30T10%3A05%3A00.123456Z%7Ex`]: [
        200,
        { submissions: [RESEARCH], next: null },
      ],
    });
    const user = userEvent.setup();
    renderAt(PAGE);
    expect(await screen.findByText(/Nothing new/)).toBeTruthy();
    // The icon group above the message (T-124j), hidden from screen readers.
    expect(
      screen.getByTestId("empty-picture").querySelectorAll("[data-artifact-icon]"),
    ).toHaveLength(3);
    expect(screen.getByRole("button", { name: "New" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(await screen.findByRole("listitem", { name: /Contact form/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show more submissions" }));
    expect(await screen.findByRole("listitem", { name: /Research request/ })).toBeTruthy();
    expect(sent.map((s) => s.path)).toContain(
      `${BASE}?limit=25&before=2026-11-30T10%3A05%3A00.123456Z%7Ex`,
    );
  });

  it("asks for a submission's records only where some were made (S-1756)", async () => {
    const sent = server({
      [`GET ${BASE}?limit=25&status=new`]: [
        200,
        {
          submissions: [
            { ...CONTACT, hasRecords: false },
            { ...RESEARCH, hasRecords: true },
          ],
          next: null,
        },
      ],
      [`GET ${BASE}/${RESEARCH.id}/records`]: [
        200,
        { records: [{ recordId: CONTACT.pageId, madeAt: "2026-12-14T15:00:00.000Z" }] },
      ],
    });
    renderAt(PAGE);
    expect(await screen.findByRole("link", { name: "draft 1" })).toBeTruthy();
    expect(sent.map((s) => s.path).filter((p) => p.endsWith("/records"))).toEqual([
      `${BASE}/${RESEARCH.id}/records`,
    ]);
  });

  it("marks one read or archived, and says so", async () => {
    let status = "new";
    const sent = server({
      [`GET ${BASE}?limit=25&status=new`]: () => [
        200,
        { submissions: status === "new" ? [CONTACT] : [], next: null },
      ],
      [`PUT ${BASE}/${CONTACT.id}/status`]: (put) => {
        status = (put.body as { status: string }).status;
        return [200, { submission: { ...CONTACT, status } }];
      },
    });
    const user = userEvent.setup();
    renderAt(PAGE);
    const card = await screen.findByRole("listitem", { name: /Contact form/ });
    expect(within(card).queryByRole("button", { name: "Mark as new" })).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Archive" }));
    expect(await screen.findByText("Contact form from Invented Visitor: Archived.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ status: "archived" });
    expect(await screen.findByText(/Nothing new/)).toBeTruthy();
  });

  it("tells anyone else who may read them, with no link", async () => {
    server({
      "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: false }],
      [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }],
      [`GET ${BASE}?limit=25&status=new`]: [404, { error: "not_found" }],
    });
    renderAt(PAGE);
    expect(
      await screen.findByText(/Only this site's managers and system managers can read/),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Public submissions" })).toBeNull();
  });
});

describe("the researcher a request is most likely from (S-1757)", () => {
  const row = (id: string, name: string, email?: string) => ({
    researcher: { id, name, ...(email === undefined ? {} : { email }) },
  });
  it("is the same email, or the same name unless the emails differ", () => {
    const ann = { name: "Invented Ann", email: "ann@example.org" };
    const other = row("1", "Invented Ann", "another-ann@example.org");
    expect(likelyResearcher([other], ann)).toBeUndefined();
    expect(likelyResearcher([other, row("2", "invented ann ")], ann)?.researcher.id).toBe("2");
    expect(likelyResearcher([other], { name: "Invented Ann" })?.researcher.id).toBe("1");
    expect(
      likelyResearcher([other, row("3", "A. Example", "ANN@example.org")], ann)?.researcher.id,
    ).toBe("3");
  });

  it("isn't added as a new one before the register is read", async () => {
    let read: () => void = () => undefined;
    server({
      [`GET ${BASE}?limit=25&status=new`]: [200, { submissions: [RESEARCH], next: null }],
      [`GET /api/researchers?siteId=${SITE_1}`]: [200, { researchers: [], more: false }],
    });
    const answer = globalThis.fetch;
    const waited = new Promise<void>((done) => (read = done));
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/researchers")) await waited;
      return answer(path, init);
    });
    renderAt(PAGE);
    await userEvent.click(
      await screen.findByRole("button", { name: "Make reading-room requests" }),
    );
    const add = await screen.findByRole("button", {
      name: "Add Invented Researcher as a new researcher",
    });
    expect(add.hasAttribute("disabled")).toBe(true);
    read();
    await waitFor(() => {
      expect(add.hasAttribute("disabled")).toBe(false);
    });
  });
});

describe("a research request made into reading-room requests (T-198f)", () => {
  const RESEARCHER = "55555555-5555-4555-8555-555555555555";
  const REC = "66666666-6666-4666-8666-666666666666";
  it("adds the visitor as a researcher, enters each record asked for, and archives the submission", async () => {
    let added = false;
    const sent = server({
      [`GET ${BASE}?limit=25&status=new`]: [200, { submissions: [RESEARCH], next: null }],
      [`GET /api/researchers?siteId=${SITE_1}`]: () =>
        [
          200,
          {
            researchers: added
              ? [{ researcher: { id: RESEARCHER, name: "Invented Researcher" }, version: 1 }]
              : [],
            more: false,
          },
        ] as Reply,
      "POST /api/researchers": () => {
        added = true;
        return [201, { researcher: { id: RESEARCHER, name: "Invented Researcher" }, version: 1 }];
      },
      "GET /api/records?q=mill&limit=25": [
        200,
        { records: [{ recordId: REC, title: "Invented mill race photographs" }], next: null },
      ],
      [`POST /api/researchers/${RESEARCHER}/requests`]: [201, { checkout: { id: "x" } }],
      [`PUT ${BASE}/${RESEARCH.id}/status`]: [
        200,
        { submission: { ...RESEARCH, status: "archived" } },
      ],
    });
    renderAt(PAGE);
    await userEvent.click(
      await screen.findByRole("button", { name: "Make reading-room requests" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Add Invented Researcher as a new researcher" }),
    );
    expect(await screen.findByText("Researcher: Invented Researcher")).toBeTruthy();
    expect(sent.find((x) => x.path === "/api/researchers" && x.method === "POST")?.body).toEqual({
      researcher: {
        siteId: SITE_1,
        name: "Invented Researcher",
        email: "researcher@example.org",
        topic: "The invented mill",
      },
    });
    await userEvent.type(await screen.findByLabelText(/words to search for/), "mill");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: /Choose: Invented mill/ }));
    await userEvent.click(screen.getByRole("button", { name: "Make 1 request" }));
    expect(
      await screen.findByText(
        "The requests are waiting in Checkouts, and the submission is archived.",
      ),
    ).toBeTruthy();
    expect(sent.find((x) => x.path.endsWith("/requests"))?.body).toEqual({
      request: { recordId: REC, note: "From the public site's research request of 2026-11-30" },
    });
    expect(sent.find((x) => x.path.endsWith("/status"))?.body).toEqual({ status: "archived" });
  });
});
