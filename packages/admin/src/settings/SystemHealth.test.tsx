// @vitest-environment jsdom
// System settings › Health (T-111c, D-238): the host check's results, what
// stops Oculus first, each with the way in use and the fix; "Check again"
// asks the server again; a refusal in plain words. Names are invented.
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
import { summaryOf, type HostProbe, type SavedHostCheck } from "./SystemHealth";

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

const PROBES: readonly HostProbe[] = [
  {
    feature: "serving",
    label: "Serving pages",
    status: "fallback",
    using: "one-request mode (SH-1)",
    detail: "The host's web server starts Oculus for each request.",
    fix: "A host that allows a port of its own runs Oculus faster.",
  },
  {
    feature: "email",
    label: "Email",
    status: "warning",
    using: "SMTP",
    detail: "Email can't be sent: the sign-in was refused (user or password).",
    fix: "Check OCULUS_SMTP_HOST, OCULUS_SMTP_PORT and OCULUS_SMTP_TLS.",
  },
  {
    feature: "files",
    label: "Files folder",
    status: "ok",
    using: "the files folder",
    detail: "Writable, outside the website's folder, 40.0 GiB free.",
  },
  {
    feature: "images",
    label: "Image work",
    status: "stop",
    using: "none",
    detail: "This host won't start a child process (EAGAIN).",
    fix: "Ask your host to allow Node.js to start child processes.",
  },
];

const saved = (probes: readonly HostProbe[]): readonly SavedHostCheck[] =>
  probes.map((p) => ({ ...p, checkedAt: "2026-12-03T18:00:00.000Z", version: "1.4.0" }));

function server(
  reply: Reply | ((s: Sent) => Reply),
  check: Reply | ((s: Sent) => Reply) = reply,
): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/health": reply,
    "POST /api/system/health": check,
  });
}

describe("System settings › Health", () => {
  it("is a tab showing the last check, what stops Oculus first, with each fix", async () => {
    const sent = server([200, { checks: saved(PROBES) }]);
    renderAt("/settings/health");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(tabs).getByRole("link", { name: "Health" }).getAttribute("href")).toBe(
      "/settings/health",
    );
    expect(await screen.findByRole("heading", { level: 2, name: "Health" })).toBeTruthy();
    expect(
      await screen.findByText("1 thing stops Oculus from working fully here. Fix it first."),
    ).toBeTruthy();
    const list = screen.getByRole("list", { name: "Each feature" });
    const headings = within(list)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Image work", "Email", "Serving pages", "Files folder"]);
    expect(within(list).getByText(/This host won't start a child process/)).toBeTruthy();
    expect(
      within(list).getByText("Ask your host to allow Node.js to start child processes."),
    ).toBeTruthy();
    expect(within(list).getByText(/In use: one-request mode/)).toBeTruthy();
    // A fallback's fix reads as a way to do better, not a problem.
    expect(within(list).getByText("To do better:")).toBeTruthy();
    expect(screen.getByText(/Last checked .*, Oculus 1\.4\.0/)).toBeTruthy();
    // The saved check is shown; nothing is checked again unasked.
    expect(sent.filter((s) => s.method === "POST" && s.path === "/api/system/health")).toHaveLength(
      0,
    );
  });

  it("checks at once when nothing is saved yet", async () => {
    const sent = server([200, { checks: [] }], [200, { checks: saved(PROBES.slice(2, 3)) }]);
    renderAt("/settings/health");
    expect(await screen.findByText("Everything Oculus needs works here.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "POST" && s.path === "/api/system/health")).toHaveLength(
      1,
    );
  });

  it("says what changed since the check before", async () => {
    const [serving] = saved(PROBES.slice(0, 1));
    if (serving === undefined) throw new Error("no probe");
    const changed: SavedHostCheck = {
      ...serving,
      previous: { status: "ok", using: "a port of its own", at: "2026-12-02T18:00:00.000Z" },
    };
    server([200, { checks: [changed] }]);
    renderAt("/settings/health");
    expect(await screen.findByText(/it was .Works., using a port of its own/)).toBeTruthy();
  });

  it("checks now on asking, and shows the new result", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server([200, { checks: saved(PROBES.slice(2, 3)) }], () => {
      calls += 1;
      return [200, { checks: saved(PROBES) }];
    });
    renderAt("/settings/health");
    expect(await screen.findByText("Everything Oculus needs works here.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => {
      expect(calls).toBe(1);
    });
    expect(
      await screen.findByText("1 thing stops Oculus from working fully here. Fix it first."),
    ).toBeTruthy();
  });

  it("says so in plain words when the server refuses", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/health");
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("summaryOf", () => {
  it("names stops first, then what is missing, else all well", () => {
    expect(summaryOf(PROBES).text).toBe(
      "1 thing stops Oculus from working fully here. Fix it first.",
    );
    expect(summaryOf(PROBES.slice(0, 2))).toEqual({
      tone: "amber",
      text: "Oculus works here; 1 thing is missing.",
    });
    expect(summaryOf(PROBES.slice(0, 1))).toEqual({
      tone: "green",
      text: "Everything Oculus needs works here.",
    });
  });
});
