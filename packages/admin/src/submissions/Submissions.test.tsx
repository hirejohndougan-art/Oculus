// @vitest-environment jsdom
// A site's Public submissions (T-088h3a): the sidebar link only for the
// site's managers; the new ones listed with their answers as text under the
// forms' labels; the status filter; "Show more"; marking read, archived and
// new again; a screen that says who may read them. Every name, address and
// message is invented.
import { cleanup, screen, within } from "@testing-library/react";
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
    const nav = await screen.findByRole("navigation", { name: "Oculus" });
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
    const nav = screen.getByRole("navigation", { name: "Oculus" });
    expect(within(nav).queryByRole("link", { name: "Public submissions" })).toBeNull();
  });
});
