// @vitest-environment jsdom
// "Check my setup" as a person walks through it (S-1530, S-1533): the
// address asks for the password again when the server wants it, and the last
// step never says everything passed when a check couldn't be made.
// Everything is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FACTS = {
  secretKeySet: true,
  previousSecretKeySet: false,
  publicReaderSet: true,
  mailAvailable: true,
  systemManagers: 2,
  organizationName: "Invented Society",
  contactAddress: "1 Example Street",
  contactEmail: "info@example.test",
  setupFinishedAt: null,
};

function server(routes: Record<string, Reply | (() => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([]), systemAdmin: true }],
    "GET /api/system/setup": [200, FACTS],
    "GET /api/organization/time-zone": [200, { timeZone: "America/Chicago", today: "2026-12-28" }],
    "GET /api/system-settings": [
      200,
      {
        settings: { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 },
        version: 1,
      },
    ],
    "POST /api/system/health": [200, { checks: [] }],
    ...routes,
  });
}

const press = (name: string) => screen.findByRole("button", { name }).then(userEvent.click);

async function toTheEnd() {
  renderAt("/settings/setup");
  await press("Start");
  for (let i = 0; i < 6; i += 1) await press("Next");
  await screen.findByRole("button", { name: "Finish setup" });
}

describe("Check my setup", () => {
  it("asks for the password again to save the address, then saves it", async () => {
    let fresh = false;
    const sent = server({
      "PUT /api/system/setup/organization": () =>
        fresh ? [200, {}] : [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": () => {
        fresh = true;
        return [200, { session: {} }];
      },
    });
    renderAt("/settings/setup");
    await press("Start");
    await press("Save the address and email");
    await userEvent.type(await screen.findByLabelText("Your password"), "invented words");
    expect(screen.queryByText(/change storage/)).toBeNull();
    await press("Confirm and continue");
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
  });

  it("says everything passed only when everything was checked", async () => {
    server();
    await toTheEnd();
    expect(await screen.findByText("Everything checked passed.")).toBeTruthy();
    cleanup();

    server({ "POST /api/system/health": [500, { error: "internal_error" }] });
    await toTheEnd();
    expect(await screen.findByText(/Some checks couldn't be made/)).toBeTruthy();
    expect(screen.queryByText("Everything checked passed.")).toBeNull();
    cleanup();

    server({ "GET /api/system-settings": [400, { error: "invalid" }] });
    await toTheEnd();
    expect(await screen.findByText(/Some checks couldn't be made/)).toBeTruthy();
    expect(screen.queryByText("Everything checked passed.")).toBeNull();
  });
});
