// @vitest-environment jsdom
// Donor links (T-067d2): links listed with their state, a link made from an
// approved form only, its address shown once with a tablet-mode link, the
// server's refusals said plainly, and withdrawing an open link. Every name
// is invented.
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
import { linkState } from "./DonorLinks";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const APPROVED = "00000000-0000-4000-8000-0000000000d1";
const DRAFT = "00000000-0000-4000-8000-0000000000d2";
const OPEN = "00000000-0000-4000-8000-0000000000f1";
const SIGNED = "00000000-0000-4000-8000-0000000000f2";

function link(id: string, more: Record<string, unknown> = {}) {
  return {
    id,
    siteId: SITE_1,
    templateId: APPROVED,
    note: "For <b>Invented</b> donor",
    createdAt: "2026-11-30T10:00:00.000Z",
    expiresAt: "2099-12-14T10:00:00.000Z",
    usedAt: null,
    revokedAt: null,
    ...more,
  };
}

function server(more: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented Reading Room",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/accessions": [200, { accessions: [], next: null }],
    "GET /api/deed-form-links": [
      200,
      { links: [link(OPEN), link(SIGNED, { usedAt: "2026-11-30T11:00:00.000Z", note: null })] },
    ],
    "GET /api/deed-templates": [
      200,
      {
        templates: [
          { id: APPROVED, title: "Gift of papers", language: "en", status: "approved" },
          { id: DRAFT, title: "Unfinished form", language: "en", status: "draft" },
        ],
      },
    ],
    ...more,
  });
}

describe("linkState", () => {
  it("puts signed before withdrawn before expired", () => {
    const now = Date.parse("2026-12-01T00:00:00.000Z");
    expect(linkState(link(OPEN), now)).toBe("open");
    expect(linkState(link(OPEN, { expiresAt: "2026-11-30T00:00:00.000Z" }), now)).toBe("expired");
    expect(linkState(link(OPEN, { revokedAt: "2026-11-30T00:00:00.000Z" }), now)).toBe("withdrawn");
    expect(
      linkState(
        link(OPEN, { usedAt: "2026-11-30T00:00:00.000Z", revokedAt: "2026-11-30T00:00:00.000Z" }),
        now,
      ),
    ).toBe("used");
  });
});

describe("the donor links screen", () => {
  it("lists links with notes as text, and offers only approved forms", async () => {
    server();
    renderAt("/donor-links");
    const table = await screen.findByRole("table");
    expect(within(table).getByText("For <b>Invented</b> donor")).toBeTruthy();
    expect(document.querySelector("td b")).toBeNull();
    expect(within(table).getByText("Open")).toBeTruthy();
    expect(within(table).getByText("Signed")).toBeTruthy();
    expect(within(table).getAllByRole("button", { name: "Withdraw" })).toHaveLength(1);
    const form = await screen.findByRole("combobox", { name: "Deed of gift form" });
    await waitFor(() => {
      expect(
        within(form)
          .getAllByRole("option")
          .map((o) => o.textContent),
      ).toEqual(["Gift of papers (en)"]);
    });
  });

  it("makes a link and shows its address once, with a tablet-mode link", async () => {
    const made = link("00000000-0000-4000-8000-0000000000f3");
    const sent = server({
      "POST /api/deed-form-links": [
        201,
        {
          link: made,
          path: "/deed-of-gift/link?t=" + "a".repeat(43),
          url: "https://archive.example.org/deed-of-gift/link?t=" + "a".repeat(43),
          emailed: false,
        },
      ],
    });
    renderAt("/donor-links");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Make the link" }));
    const status = await screen.findByRole("status");
    expect(
      within(status).getByText("https://archive.example.org/deed-of-gift/link?t=" + "a".repeat(43)),
    ).toBeTruthy();
    expect(
      within(status).getByRole("link", { name: "Open on this tablet" }).getAttribute("href"),
    ).toBe("https://archive.example.org/deed-of-gift/link?t=" + "a".repeat(43) + "&tablet=1");
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({ siteId: SITE_1, templateId: APPROVED, days: 14 });
  });

  it("sends the donor's address when asked, and says plainly when mail isn't set up", async () => {
    const sent = server({
      "POST /api/deed-form-links": [409, { error: "mail_not_set_up" }],
    });
    renderAt("/donor-links");
    const user = userEvent.setup();
    await user.type(
      await screen.findByRole("textbox", { name: /Email it to the donor/ }),
      "donor@example.org",
    );
    await user.click(screen.getByRole("button", { name: "Make the link" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Email isn't set up");
    expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({
      emailTo: "donor@example.org",
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the day a link ends here, not the day in Greenwich (S-1798)", async () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      server({
        "GET /api/deed-form-links": [
          200,
          { links: [link(OPEN, { expiresAt: "2099-01-12T02:00:00.000Z" })] },
        ],
      });
      renderAt("/donor-links");
      expect(await screen.findByText("2099-01-11")).toBeTruthy();
      expect(screen.queryByText("2099-01-12")).toBeNull();
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("says the forms couldn't be read, not that none is approved (S-1798)", async () => {
    server({ "GET /api/deed-templates": [500, { error: "server_error" }] });
    renderAt("/donor-links");
    expect(
      await screen.findByText(/The deed templates couldn't be loaded/, {}, { timeout: 10_000 }),
    ).toBeTruthy();
    expect(screen.queryByText(/There is no approved deed/)).toBeNull();
  }, 15_000);

  it("withdraws an open link", async () => {
    const sent = server({ [`POST /api/deed-form-links/${OPEN}/revoke`]: [200, {}] });
    renderAt("/donor-links");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Withdraw" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === `/api/deed-form-links/${OPEN}/revoke`)).toBe(true);
    });
  });
});
