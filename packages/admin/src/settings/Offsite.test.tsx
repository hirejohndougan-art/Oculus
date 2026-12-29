// @vitest-environment jsdom
// Settings › Off-site copies (S-594, D-781): off until turned on, what is
// there and what waits, why the storage can't be used, the secret never
// shown, and copies kept only there deleted only after a person confirms.
// Everything is invented.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org",
};
const KEY = `${ORG_A}/sha256/ab/${"ab".repeat(32)}`;
const SETTINGS = {
  enabled: true,
  address: "https://s3.example.org/invented/oculus",
  region: "us-west-002",
  keyId: "AKIDFAKE01",
  secretHint: "wxyz",
  bags: false,
  version: 2,
  changedAt: "2026-12-20T10:00:00.000Z",
};
const VIEW = {
  settings: SETTINGS,
  state: {
    lookedAt: "2026-12-23T10:00:00.000Z",
    reachedAt: "2026-12-23T10:00:00.000Z",
    problem: null,
    problemSince: null,
  },
  summary: {
    copied: 40,
    copiedBytes: 30_000_000,
    waiting: 3,
    waitingBytes: 5_000_000,
    failing: 1,
    heldBack: 0,
    onlyOffsite: 1,
    onlyOffsiteBytes: 2_000_000,
    lastCopiedAt: "2026-12-23T10:00:00.000Z",
  },
  files: [
    {
      key: KEY,
      kind: "file",
      name: "invented-withdrawn.tif",
      bytes: 2_000_000,
      copiedAt: "2026-12-01T10:00:00.000Z",
      failure: null,
      removalAsked: false,
    },
  ],
  bags: [],
  failing: [
    {
      key: `${KEY}x`,
      kind: "file",
      name: "invented-other.tif",
      bytes: 100,
      copiedAt: null,
      failure: "occupied",
      removalAsked: false,
    },
  ],
};

function server(view: Reply, extra: Record<string, Reply> = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/offsite": view,
    ...extra,
  });
}

describe("Settings › Off-site copies", () => {
  it("is a Preservation tab that says it is off, with nothing sent", async () => {
    server([
      200,
      {
        ...VIEW,
        settings: { ...SETTINGS, enabled: false, address: "", keyId: "", version: 0 },
        state: { lookedAt: null, reachedAt: null, problem: null, problemSince: null },
        summary: null,
        files: [],
        failing: [],
      },
    ]);
    renderAt("/settings/offsite");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Off-site copies" }).getAttribute("href")).toBe(
      "/settings/offsite",
    );
    expect(await screen.findByText(/Nothing is sent anywhere/)).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: /Copy every file/ }).checked,
    ).toBe(false);
    expect(screen.queryByRole("button", { name: "Check the storage" })).toBeNull();
    expect(screen.getByText("Nothing is kept only off-site.")).toBeTruthy();
  });

  it("shows the totals and what couldn't be sent, and saves without a secret left empty", async () => {
    const sent = server([200, VIEW], {
      "PUT /api/system/preservation/offsite/settings": [200, SETTINGS],
    });
    renderAt("/settings/offsite");
    expect(await screen.findByText("40 files copied, 28.6 MB")).toBeTruthy();
    expect(screen.getByText("3 files waiting to be sent, 4.8 MB")).toBeTruthy();
    expect(screen.getByText(/invented-other.tif: a different file is already/)).toBeTruthy();
    const secret = screen.getByLabelText<HTMLInputElement>("Access key secret");
    expect([secret.type, secret.value]).toEqual(["password", ""]);
    expect(secret.placeholder).toContain("wxyz");
    fireEvent.click(screen.getByRole("checkbox", { name: "Copy finished bags too" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Copying starts within a few minutes/)).toBeTruthy();
    const body = sent.find((r) => r.method === "PUT")?.body as Record<string, unknown>;
    expect(body).toEqual({
      enabled: true,
      address: SETTINGS.address,
      region: "us-west-002",
      keyId: "AKIDFAKE01",
      bags: true,
      version: 2,
    });
  });

  it("says why the storage can't be used, and offers to take it over only then", async () => {
    server(
      [
        200,
        {
          ...VIEW,
          state: {
            ...VIEW.state,
            problem: "other_install",
            problemSince: "2026-12-22T10:00:00.000Z",
          },
        },
      ],
      { "POST /api/system/preservation/offsite/check": [200, { problem: "refused" }] },
    );
    renderAt("/settings/offsite");
    expect(await screen.findByText(/filled by another copy of Oculus/)).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /restored or moved/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check the storage" }));
    expect(await screen.findByText(/refused the access key/)).toBeTruthy();
  });

  it("deletes a copy kept only off-site only after it is confirmed", async () => {
    const sent = server([200, VIEW], {
      "POST /api/system/preservation/offsite/removals": [200, { asked: 1 }],
    });
    renderAt("/settings/offsite");
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Delete invented-withdrawn.tif from the off-site storage",
      }),
    );
    expect(await screen.findByText(/It may be the last copy/)).toBeTruthy();
    expect(sent.some((r) => r.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(await screen.findByText(/1 copy will be deleted/)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({ copies: [KEY] });
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/offsite");
    expect(
      await screen.findByText("Only system managers can set up off-site copies."),
    ).toBeTruthy();
  });

  it("never saves the settings as they were before a correction (S-1888)", async () => {
    server([200, VIEW], {
      "PUT /api/system/preservation/offsite/settings": [
        403,
        { error: "reauthentication_required" },
      ],
    });
    renderAt("/settings/offsite");
    const changes: (() => void)[] = [
      () =>
        fireEvent.change(screen.getByLabelText("Access key secret"), { target: { value: "new" } }),
      () => fireEvent.click(screen.getByRole("checkbox", { name: "Copy finished bags too" })),
      () => fireEvent.click(screen.getByRole("checkbox", { name: /Copy every file/ })),
    ];
    for (const change of changes) {
      fireEvent.click(await screen.findByRole("button", { name: "Save" }));
      expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
      change();
      expect(screen.queryByRole("heading", { name: "Confirm it's you" })).toBeNull();
    }
  });
});
