// @vitest-environment jsdom
// Settings › Publishing (S-085a): the review step shown on or off, turned
// on or off only once confirmed (sent with what the server expects, a fresh
// sign-in asked for when it wants one); the server's refusal shown.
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

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };
const OFF = { required: false, changedBy: null, changedAt: null };
const ON = {
  required: true,
  changedBy: "0b0f7c0e-5d0a-4a54-9a43-2f6f1f1f0001",
  changedAt: "2026-11-30T18:00:00.000Z",
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>, person: unknown = admin) {
  return fakeServer({ "GET /api/me": [200, person], ...routes });
}

describe("publishing settings", () => {
  it("shows the review step off, and turns it on once confirmed", async () => {
    const sent = server({
      "GET /api/organization/approval-step": [200, OFF],
      "PUT /api/organization/approval-step": [200, ON],
    });
    const user = userEvent.setup();
    renderAt("/settings/publishing");
    expect(await screen.findByText(/The review step is off\./)).toBeTruthy();
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Publishing" })).toBeTruthy();
    // Never changed: no date.
    expect(screen.queryByText(/Last changed on/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Turn the review step on" }));
    // Asked first, saying what changes; nothing sent yet.
    expect(await screen.findByText(/must be marked ready for review/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Turn it on" }));
    expect(await screen.findByText("The review step is now on.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe("/api/organization/approval-step");
    expect(put?.body).toEqual({ required: true });
    // The page now shows it on, with the day it changed and the other button.
    expect(screen.getByText(/The review step is on\./)).toBeTruthy();
    expect(screen.getByText(/Last changed on November \d+, 2026\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn the review step off" })).toBeTruthy();
  });

  it("turns it off once confirmed, and cancelling sends nothing", async () => {
    const sent = server({
      "GET /api/organization/approval-step": [200, ON],
      "PUT /api/organization/approval-step": [200, { ...OFF, changedAt: ON.changedAt }],
    });
    const user = userEvent.setup();
    renderAt("/settings/publishing");
    await user.click(await screen.findByRole("button", { name: "Turn the review step off" }));
    expect(await screen.findByText(/published straight from a draft again/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Turn the review step off" }));
    await user.click(await screen.findByRole("button", { name: "Turn it off" }));
    expect(await screen.findByText("The review step is now off.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ required: false });
  });

  it("asks for a fresh sign-in when the server wants one", async () => {
    server({
      "GET /api/organization/approval-step": [200, OFF],
      "PUT /api/organization/approval-step": [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/publishing");
    await user.click(await screen.findByRole("button", { name: "Turn the review step on" }));
    await user.click(await screen.findByRole("button", { name: "Turn it on" }));
    expect(await screen.findByText(/To change the review step, enter your password/)).toBeTruthy();
  });

  it("shows the server's refusal and leaves the setting as it was", async () => {
    server({
      "GET /api/organization/approval-step": [200, OFF],
      "PUT /api/organization/approval-step": [403, { error: "not_permitted" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/publishing");
    await user.click(await screen.findByRole("button", { name: "Turn the review step on" }));
    await user.click(await screen.findByRole("button", { name: "Turn it on" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/The review step is off\./)).toBeTruthy();
    expect(screen.queryByText("The review step is now on.")).toBeNull();
  });
});

describe("review fixes (S-085a, Stage 2, W9)", () => {
  it("names the organization it changes, and says what this person's change did", async () => {
    const sent = server({
      "GET /api/organization/approval-step": [200, ON],
      "PUT /api/organization/approval-step": [200, OFF],
    });
    const user = userEvent.setup();
    renderAt("/settings/publishing");
    expect(await screen.findByText(/The review step is on\./)).toBeTruthy();
    expect(screen.getByText("For Invented Archive only.")).toBeTruthy();
    expect(
      screen.getByText(/Turning the review step on or off asks for your password/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Turn the review step off" }));
    await user.click(await screen.findByRole("button", { name: "Turn it off" }));
    expect(await screen.findByText("The review step is now off.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").map((s) => s.body)).toEqual([
      { required: false },
    ]);
  });
});
