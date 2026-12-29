// @vitest-environment jsdom
// Settings › Time zone (T-034g): the organization's zone and its day shown;
// a change sent only once confirmed, with what the server expects (a fresh
// sign-in asked for when it wants one); a name that can't be a zone refused
// before anything is asked or sent; the server's refusal shown.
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
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import { looksLikeTimeZone } from "./TimeZone";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
const UTC = { timeZone: "UTC", today: "2026-12-01" };
const CHICAGO = { timeZone: "America/Chicago", today: "2026-11-30" };

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>, person: unknown = admin) {
  return fakeServer({ "GET /api/me": [200, person], ...routes });
}

/** Makes the browser report `zone` as its own. */
function browserIn(zone: string) {
  const base = new Intl.DateTimeFormat("en-US").resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
    ...base,
    timeZone: zone,
  });
}

const field = () => screen.getByRole("textbox", { name: "New time zone" });
const puts = (sent: Sent[]) => sent.filter((s) => s.method === "PUT");

describe("time zone settings", () => {
  it("shows the zone and its day, and changes it once confirmed", async () => {
    browserIn("UTC");
    const sent = server({
      "GET /api/organization/time-zone": [200, UTC],
      "PUT /api/organization/time-zone": [200, CHICAGO],
    });
    const user = userEvent.setup();
    renderAt("/settings/time-zone");
    // The day as the server gave it, never shifted by the browser's zone.
    expect(
      await screen.findByText("The time zone is UTC. Today is Tuesday, December 1, 2026 there."),
    ).toBeTruthy();
    expect(screen.getByText("For Invented Archive only.")).toBeTruthy();
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Time zone" })).toBeTruthy();
    await user.type(field(), "  America/Chicago ");
    await user.click(screen.getByRole("button", { name: "Change the time zone" }));
    // Asked first, saying what changes; nothing sent yet.
    expect(
      await screen.findByRole("heading", { name: "Change the time zone to America/Chicago?" }),
    ).toBeTruthy();
    expect(screen.getByText(/becomes public when that day begins there/)).toBeTruthy();
    expect(puts(sent)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Change it" }));
    expect(await screen.findByText("The time zone is now America/Chicago.")).toBeTruthy();
    expect(puts(sent).map((s) => [s.path, s.body])).toEqual([
      ["/api/organization/time-zone", { timeZone: "America/Chicago" }],
    ]);
    expect(
      screen.getByText(
        "The time zone is America/Chicago. Today is Monday, November 30, 2026 there.",
      ),
    ).toBeTruthy();
    expect((field() as HTMLInputElement).value).toBe("");
  });

  it("writes the day in the admin's language (S-2028)", async () => {
    await loadAdminCatalog("es");
    browserIn("UTC");
    server(
      { "GET /api/organization/time-zone": [200, UTC] },
      { ...admin, language: "es", draftLanguages: true },
    );
    try {
      renderAt("/settings/time-zone");
      expect(await screen.findByText(/martes, 1 de diciembre de 2026/)).toBeTruthy();
    } finally {
      applyAdminLanguage("en");
    }
  });

  it("cancelling sends nothing, and a name that can't be a zone is never asked about", async () => {
    browserIn("UTC");
    const sent = server({ "GET /api/organization/time-zone": [200, UTC] });
    const user = userEvent.setup();
    renderAt("/settings/time-zone");
    await screen.findByText(/The time zone is UTC\./);
    for (const bad of ["Chicago", "US/Central", "localtime", "America/Chicago; DROP", "utc"]) {
      await user.clear(field());
      await user.type(field(), bad);
      await user.click(screen.getByRole("button", { name: "Change the time zone" }));
      expect(await screen.findByText(/Type a time zone as an area and a place/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Change it" })).toBeNull();
      // Focus is back on the field, marked invalid and described by the
      // message, so the refusal is read out (review).
      expect(document.activeElement).toBe(field());
      expect(field().getAttribute("aria-invalid")).toBe("true");
      const described = (field().getAttribute("aria-describedby") ?? "").split(" ");
      expect(
        described.some((id) =>
          document.getElementById(id)?.textContent.includes("Type a time zone as an area"),
        ),
      ).toBe(true);
    }
    // The zone it already has: said so, not sent.
    await user.clear(field());
    await user.type(field(), "UTC");
    await user.click(screen.getByRole("button", { name: "Change the time zone" }));
    expect(await screen.findByText("The time zone is already UTC.")).toBeTruthy();
    expect(document.activeElement).toBe(field());
    await user.clear(field());
    await user.type(field(), "Europe/London");
    await user.click(screen.getByRole("button", { name: "Change the time zone" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(puts(sent)).toEqual([]);
    expect(screen.queryByText(/The time zone is now/)).toBeNull();
  });

  it("offers this computer's zone when it differs, and what was offered is what is sent", async () => {
    browserIn("America/Chicago");
    const sent = server({
      "GET /api/organization/time-zone": [200, UTC],
      "PUT /api/organization/time-zone": [200, CHICAGO],
    });
    const user = userEvent.setup();
    renderAt("/settings/time-zone");
    await user.click(
      await screen.findByRole("button", {
        name: "Use this computer’s time zone (America/Chicago)",
      }),
    );
    await screen.findByRole("heading", { name: "Change the time zone to America/Chicago?" });
    await user.click(screen.getByRole("button", { name: "Change it" }));
    expect(await screen.findByText("The time zone is now America/Chicago.")).toBeTruthy();
    expect(puts(sent).map((s) => s.body)).toEqual([{ timeZone: "America/Chicago" }]);
    // Now the same as the organization's: no longer offered.
    expect(screen.queryByRole("button", { name: /Use this computer/ })).toBeNull();
  });

  it("doesn't offer a computer zone the server wouldn't take", async () => {
    browserIn("US/Central");
    server({ "GET /api/organization/time-zone": [200, UTC] });
    renderAt("/settings/time-zone");
    await screen.findByText(/The time zone is UTC\./);
    expect(screen.queryByRole("button", { name: /Use this computer/ })).toBeNull();
  });

  it("asks for a fresh sign-in when the server wants one", async () => {
    browserIn("UTC");
    server({
      "GET /api/organization/time-zone": [200, UTC],
      "PUT /api/organization/time-zone": [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/time-zone");
    await screen.findByText(/The time zone is UTC\./);
    await user.type(field(), "Europe/London");
    await user.click(screen.getByRole("button", { name: "Change the time zone" }));
    await user.click(await screen.findByRole("button", { name: "Change it" }));
    expect(await screen.findByText(/To change the time zone, enter your password/)).toBeTruthy();
  });

  it("shows the server's refusal and leaves the zone as it was", async () => {
    browserIn("UTC");
    server({
      "GET /api/organization/time-zone": [200, UTC],
      "PUT /api/organization/time-zone": [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["timeZone"],
              code: "unknown_time_zone",
              message: "Choose a time zone such as America/Chicago.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/time-zone");
    await screen.findByText(/The time zone is UTC\./);
    await user.type(field(), "America/Nowhere");
    await user.click(screen.getByRole("button", { name: "Change the time zone" }));
    await user.click(await screen.findByRole("button", { name: "Change it" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/The time zone is UTC\./)).toBeTruthy();
    expect(screen.queryByText(/The time zone is now/)).toBeNull();
  });

  it("says so when the database no longer knows the stored zone", async () => {
    browserIn("UTC");
    server({
      "GET /api/organization/time-zone": [200, { timeZone: "America/Oldtown", today: "" }],
    });
    renderAt("/settings/time-zone");
    expect(await screen.findByText(/the database no longer knows that name/)).toBeTruthy();
    expect(screen.queryByText(/Today is/)).toBeNull();
  });

  it("is for system managers only", async () => {
    const sent = server({ "GET /api/organization/time-zone": [200, UTC] }, me(SITES));
    renderAt("/settings/time-zone");
    expect(await screen.findByText(/Only system managers can see or change/)).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/organization/time-zone")).toBe(false);
  });
});

describe("looksLikeTimeZone", () => {
  it("takes UTC and Area/Location names only", () => {
    for (const good of ["UTC", "America/Chicago", "America/Argentina/Buenos_Aires", "Asia/Tokyo"]) {
      expect(looksLikeTimeZone(good), good).toBe(true);
    }
    for (const bad of [
      "",
      "utc",
      "GMT",
      "US/Central",
      "EST5EDT",
      "localtime",
      "America/",
      "x".repeat(70),
    ]) {
      expect(looksLikeTimeZone(bad), bad).toBe(false);
    }
  });
});
