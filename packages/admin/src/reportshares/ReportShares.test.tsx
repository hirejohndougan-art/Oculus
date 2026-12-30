// @vitest-environment jsdom
// Reports shared outside Oculus (T-176b2, D-681): a link made for the report
// chosen and shown once, its history in words as text, revoked only after a
// question, nothing offered to someone who may not share, and no panel when
// the server doesn't answer. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import type { ReportReply } from "./ReportReplies";
import ReportShares, { type ReportShare, type ReportShareList } from "./ReportShares";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RECORD = "11111111-1111-4111-8111-111111111111";
const TREATMENT = "22222222-2222-4222-8222-222222222222";
const CHECK = "33333333-3333-4333-8333-333333333333";
const SHARE = "44444444-4444-4444-8444-444444444444";
const LIST = `GET /api/report-shares?recordId=${RECORD}`;

const share = (extra: Partial<ReportShare> = {}): ReportShare => ({
  id: SHARE,
  kind: "treatment",
  reportId: TREATMENT,
  note: "For <b>Ada</b>",
  createdByName: "Invented Worker",
  createdAt: "2026-12-20T10:00:00.000Z",
  expiresAt: "2027-01-03T10:00:00.000Z",
  revokedAt: null,
  revokedByName: null,
  open: true,
  opened: 2,
  lastOpenedAt: "2026-12-22T10:00:00.000Z",
  downloaded: 1,
  allowReply: false,
  ...extra,
});
const list = (extra: Partial<ReportShareList> = {}): ReportShareList => ({
  reports: [
    { kind: "treatment", reportId: TREATMENT, on: "2026-12-01" },
    { kind: "condition_check", reportId: CHECK, on: "2026-11-01" },
  ],
  shares: [share()],
  mayShare: true,
  ...extra,
});
const REPLIES = `GET /api/report-replies?recordId=${RECORD}`;
const REPLY = "55555555-5555-4555-8555-555555555555";
const reply = (extra: Partial<ReportReply> = {}): ReportReply => ({
  id: REPLY,
  kind: "condition_check",
  senderName: "Ada <b>",
  recommendations: "Keep it flat",
  receivedAt: "2026-12-22T10:00:00.000Z",
  state: "waiting",
  decidedByName: null,
  decidedAt: null,
  becameKind: null,
  files: [],
  ...extra,
});
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ReportShares target={{ recordId: RECORD }} />
    </QueryClientProvider>,
  );

describe("reports shared outside Oculus", () => {
  it("make a link for the report chosen, and show it once", async () => {
    const path = `/shared-report/${"A".repeat(43)}`;
    const sent = fakeServer({
      [LIST]: [200, list({ shares: [] })],
      "POST /api/report-shares": [201, { share: share(), path }],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Share a report" }));
    await userEvent.click(screen.getByRole("button", { name: /Which report/ }));
    await userEvent.click(
      await screen.findByRole("option", { name: "Condition check, 2026-11-01" }),
    );
    await userEvent.type(screen.getByRole("textbox", { name: /Who it is for/ }), "Ada");
    await userEvent.click(screen.getByRole("button", { name: "Make the link" }));
    expect(await screen.findByText(`${window.location.origin}${path}`)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      kind: "condition_check",
      reportId: CHECK,
      lifetimeDays: 14,
      note: "Ada",
    });
    // Starting another takes it off the screen.
    await userEvent.click(screen.getByRole("button", { name: "Share a report" }));
    expect(screen.queryByText(/shared-report/)).toBeNull();
  });

  it("list each link's history as text, and revoke one after asking", async () => {
    const sent = fakeServer({
      [LIST]: [200, list()],
      [`POST /api/report-shares/${SHARE}/revoke`]: [200, share({ open: false })],
    });
    show();
    const links = await screen.findByRole("list", { name: "Links" });
    expect(links.textContent).toContain("Treatment, 2026-12-01 · For <b>Ada</b>");
    expect(links.textContent).toContain(
      "open until 2027-01-03 · made 2026-12-20 by Invented Worker · opened 2 times, last 2026-12-22 · PDF downloaded",
    );
    await userEvent.click(screen.getByRole("button", { name: /^Revoke the link: / }));
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Revoke the link" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path.endsWith("/revoke"))).toBe(true);
    });
  });

  it("ask for a reply only when ticked", async () => {
    const sent = fakeServer({
      [LIST]: [200, list({ shares: [] })],
      "POST /api/report-shares": [
        201,
        { share: share(), path: `/shared-report/${"A".repeat(43)}` },
      ],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Share a report" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /send recommendations/ }));
    await userEvent.click(screen.getByRole("button", { name: "Make the link" }));
    await screen.findByText(/shared-report/);
    expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({ allowReply: true });
  });

  it("list what was sent back as text, and add it with the condition chosen", async () => {
    const sent = fakeServer({
      [LIST]: [200, list()],
      [REPLIES]: [
        200,
        {
          replies: [
            reply({
              files: [
                { position: 1, name: "corner.jpg", scan: "clean" },
                { position: 2, name: "back.jpg", scan: "pending" },
              ],
            }),
            reply({
              id: CHECK,
              state: "accepted",
              becameKind: "assessment",
              decidedAt: "2026-12-23T10:00:00.000Z",
              decidedByName: "Boss",
            }),
          ],
        },
      ],
      [`POST /api/report-replies/${REPLY}/accept`]: [200, reply({ state: "accepted" })],
    });
    show();
    const back = await screen.findByRole("list", { name: "Sent back" });
    expect(back.textContent).toContain("Ada <b>");
    expect(back.textContent).toContain("back.jpg: waiting for its virus scan");
    expect(back.textContent).toContain("added as an assessment 2026-12-23 by Boss");
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("src"))).toEqual([
      `/api/report-replies/${REPLY}/photos/1`,
    ]);
    // The one already decided offers nothing.
    expect(screen.getAllByRole("button", { name: /^Dismiss/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /^Add to the record: / }));
    await userEvent.click(screen.getByRole("button", { name: /The condition they describe/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Fair" }));
    await userEvent.click(screen.getByRole("button", { name: "Add to the record" }));
    await waitFor(() => {
      expect(sent.find((s) => s.path.endsWith("/accept"))?.body).toEqual({ condition: "fair" });
    });
  });

  it("dismiss one only after asking, and say why it was refused", async () => {
    const sent = fakeServer({
      [LIST]: [200, list()],
      [REPLIES]: [200, { replies: [reply()] }],
      [`POST /api/report-replies/${REPLY}/dismiss`]: [
        422,
        { error: "invalid", issues: [{ path: [], code: "already_decided", message: "Decided." }] },
      ],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Dismiss: / }));
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Decided.");
  });

  it("say the day here on which one was opened, not London's (S-1967)", async () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      fakeServer({
        [LIST]: [200, list({ shares: [share({ lastOpenedAt: "2026-12-23T01:30:00.000Z" })] })],
      });
      show();
      const links = await screen.findByRole("list", { name: "Links" });
      expect(links.textContent).toContain("last 2026-12-22");
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("offer nothing to change to someone who may only look", async () => {
    fakeServer({
      [LIST]: [
        200,
        list({
          mayShare: false,
          shares: [
            share({ open: false, revokedAt: "2026-12-21T18:00:00.000Z", revokedByName: "Boss" }),
            share({ id: CHECK, open: false, opened: 0, lastOpenedAt: null, downloaded: 0 }),
          ],
        }),
      ],
    });
    show();
    const links = await screen.findByRole("list", { name: "Links" });
    expect(links.textContent).toContain("revoked 2026-12-21 by Boss");
    expect(links.textContent).toContain("expired 2027-01-03");
    expect(links.textContent).toContain("not opened yet");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("stay off the page when there is nothing to share, or no answer", async () => {
    const sent = fakeServer({ [LIST]: [200, list({ reports: [], shares: [] })] });
    const { container } = show();
    await waitFor(() => {
      expect(sent.length).toBe(1);
    });
    expect(container.textContent).toBe("");
  });
});
