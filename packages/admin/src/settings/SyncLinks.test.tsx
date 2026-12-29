// @vitest-environment jsdom
// Settings › Sync links (S-495): a sync key made for one of the person's own
// sets, its secret shown once and gone for good when put away; keys listed
// without it and revoked after asking, naming the links that use one; links
// made with the other install's key (which leaves the page once sent), run,
// changed, turned off and removed; the last run in plain words; a host the
// server doesn't list said beside the link; names shown as text.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { linkHostListed } from "./SyncLinks";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = {
  ...me([
    {
      siteId: SITE_1,
      organizationId: ORG_A,
      siteName: "Invented archive site",
      organizationName: "Invented Archive",
    },
  ]),
  systemAdmin: true,
};
const SET = "5e2d0f4b-7a8c-4d9e-9f0a-2b3c4d5e6f70";
const KEY = {
  id: "6f3e1a5c-8b9d-4e0f-8a1b-3c4d5e6f7081",
  name: "Invented harbour <img src=x onerror=alert(1)>",
  setId: SET,
  hint: "AbC1",
  createdBy: admin.userId,
  createdAt: "2026-12-20T10:00:00.000Z",
  revokedAt: null as string | null,
};
const THEIR_KEY = {
  ...KEY,
  id: "704f2b6d-9cae-4f1a-9b2c-4d5e6f708192",
  name: "Another manager's key",
  createdBy: "00000000-0000-4000-8000-0000000000aa",
};
const LINK = {
  id: "8150a37e-adbf-4a2b-8c3d-5e6f708192a3",
  name: "Invented museum",
  baseUrl: "https://museum.example.org/oculus",
  remoteKeyHint: "Zz99",
  syncKeyId: KEY.id,
  direction: "both",
  everyMinutes: 60,
  enabled: true,
  createdBy: admin.userId,
  createdAt: "2026-12-20T11:00:00.000Z",
  nextRunAt: "2026-12-23T15:00:00.000Z",
  lastRunAt: "2026-12-23T14:00:00.000Z" as string | null,
  lastOutcome: "done" as string | null,
  lastReport: { pulled: 2, pushed: 5, conflicts: 1, failed: 0 } as Record<string, unknown> | null,
  conflicts: 1,
  version: 7,
};
const SECRET = `os_${"Q".repeat(39)}AbC1`;
const REMOTE = `os_${"R".repeat(39)}Zz99`;

function server(
  over: {
    links?: (typeof LINK)[];
    keys?: (typeof KEY)[];
    hosts?: string[];
    routes?: Parameters<typeof fakeServer>[0];
  } = {},
) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/sets": [
      200,
      {
        sets: [
          { id: SET, name: "Invented ferry records", mine: true },
          { id: "x", name: "Someone else's set", mine: false },
        ],
      },
    ],
    "GET /api/system/sync-keys": [200, { keys: over.keys ?? [KEY, THEIR_KEY] }],
    "GET /api/system/sync-links": [
      200,
      { links: over.links ?? [LINK], hostsAllowed: over.hosts ?? ["museum.example.org"] },
    ],
    "POST /api/system/sync-keys": [201, { key: { ...KEY, id: "new" }, secret: SECRET }],
    "POST /api/system/sync-links": [201, { link: LINK }],
    [`POST /api/system/sync-links/${LINK.id}`]: [200, { link: LINK }],
    [`POST /api/system/sync-links/${LINK.id}/remove`]: [200, { id: LINK.id, removed: true }],
    [`POST /api/system/sync-keys/${KEY.id}/revoke`]: [200, { key: KEY }],
    ...over.routes,
  });
}

async function choose(user: UserEvent, label: RegExp, option: string) {
  await user.click(screen.getByRole("button", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

describe("the Sync links settings", () => {
  it("make a key for one of the person's own sets, its secret shown once", async () => {
    const sent = server();
    const user = userEvent.setup();
    const { container } = renderAt("/settings/sync-links");
    expect((await screen.findByRole("link", { name: "Sync links" })).getAttribute("href")).toBe(
      "/settings/sync-links",
    );
    const form = await screen.findByRole("form", { name: "Make a key" });
    // Names as text, never markup.
    expect(container.querySelector("img")).toBeNull();
    await user.type(
      within(form).getByRole("textbox", { name: /Which install/ }),
      " Invented port ",
    );
    await user.click(within(form).getByRole("button", { name: /Your set of records/ }));
    expect(await screen.findByRole("option", { name: "Invented ferry records" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Someone else's set" })).toBeNull();
    await user.click(screen.getByRole("option", { name: "Invented ferry records" }));
    await user.click(within(form).getByRole("button", { name: "Make the key" }));
    expect(await screen.findByText(SECRET)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      name: "Invented port",
      setId: SET,
      confirm: true,
    });
    await user.click(screen.getByRole("button", { name: "I have copied it" }));
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("put a shown secret away as soon as anything else is changed", async () => {
    server();
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    const form = await screen.findByRole("form", { name: "Make a key" });
    await user.type(within(form).getByRole("textbox", { name: /Which install/ }), "Invented port");
    await choose(user, /Your set of records/, "Invented ferry records");
    await user.click(within(form).getByRole("button", { name: "Make the key" }));
    expect(await screen.findByText(SECRET)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Run Invented museum now" }));
    await screen.findByText(/runs next time/);
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("revoke a key only after asking, naming the links that use it", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    await user.click(await screen.findByRole("button", { name: `Revoke the key for ${KEY.name}` }));
    expect(screen.getByText(/These links here use it too.*Invented museum/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Revoke it" }));
    await screen.findByText(`The key for ${KEY.name} is revoked.`);
    expect(sent.find((s) => s.method === "POST")).toMatchObject({
      path: `/api/system/sync-keys/${KEY.id}/revoke`,
      body: { confirm: true },
    });
  });

  it("make a link with the other install's key, which then leaves the page", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    const form = await screen.findByRole("form", { name: "Make a link" });
    await user.type(within(form).getByRole("textbox", { name: /Name of the other/ }), "Port");
    await user.type(
      within(form).getByRole("textbox", { name: /Its address/ }),
      "https://port.example.org",
    );
    expect(within(form).getByText(/won't run until it is listed/)).toBeTruthy();
    const field = within(form).getByLabelText<HTMLInputElement>(/The key it gave you/);
    // Never readable on the screen, even while it is typed.
    expect(field.type).toBe("password");
    await user.type(field, REMOTE);
    await user.click(within(form).getByRole("button", { name: /Your key and set here/ }));
    // Only the person's own keys: a link acts as its maker (D-361).
    expect(screen.queryByRole("option", { name: /Another manager's key/ })).toBeNull();
    await user.click(
      await screen.findByRole("option", { name: `${KEY.name} (Invented ferry records)` }),
    );
    await choose(user, /Which way/, "Only from the other install to here");
    await user.click(within(form).getByRole("button", { name: "Make the link" }));
    await screen.findByText("The link to Port is made and on.");
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      name: "Port",
      url: "https://port.example.org",
      remoteKey: REMOTE,
      syncKeyId: KEY.id,
      direction: "pull",
      everyMinutes: 60,
      confirm: true,
    });
    expect(field.value).toBe("");
    expect(document.body.innerHTML).not.toContain(REMOTE);
  });

  it("show the last run, run a link now, change it, turn it off and remove it", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    expect(
      await screen.findByText(
        /2026-12-23 14:00: finished\. Brought here: 2\. Sent: 5\. Changed on both: 1\. Failed: 0\./,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "1 record needs your choice" }).getAttribute("href"),
    ).toBe("/settings/sync-conflicts");
    const posts = () => sent.filter((s) => s.method === "POST").map((s) => s.body);
    await user.click(screen.getByRole("button", { name: "Run Invented museum now" }));
    await screen.findByText(/runs next time/);
    await user.click(screen.getByRole("button", { name: "Turn off Invented museum" }));
    await screen.findByText(/Nothing is copied until it is turned on/);
    await user.click(screen.getByRole("button", { name: "Change Invented museum" }));
    const form = screen.getByRole("form", { name: "Change Invented museum" });
    await user.click(within(form).getByRole("button", { name: /How often/ }));
    await user.click(await screen.findByRole("option", { name: "Every day" }));
    await user.click(within(form).getByRole("button", { name: "Save the change" }));
    await screen.findByText("Invented museum is changed.");
    await user.click(screen.getByRole("button", { name: "Remove Invented museum" }));
    expect(posts()).toEqual([
      { version: 7, runNow: true },
      { version: 7, enabled: false },
      { version: 7, direction: "both", everyMinutes: 1440 },
    ]);
    await user.click(screen.getByRole("button", { name: "Remove it" }));
    await screen.findByText("Invented museum is removed.");
    expect(sent.find((s) => s.path.endsWith("/remove"))?.body).toEqual({ confirm: true });
  });

  it("say why a run stopped, and that a host isn't listed", async () => {
    server({
      hosts: [],
      links: [
        {
          ...LINK,
          lastOutcome: "failed",
          lastReport: { stopped: "remote_key_refused" },
          conflicts: 0,
        },
        {
          ...LINK,
          id: "9261b48f-becf-4b3c-9d4e-6f708192a3b4",
          name: "Invented library",
          lastOutcome: "failed",
          lastReport: { stopped: "remote_list" },
          conflicts: 0,
        },
        {
          ...LINK,
          id: "a372c590-cfd0-4c4d-8e5f-708192a3b4c5",
          name: "Invented school",
          lastRunAt: null,
          lastOutcome: null,
          lastReport: null,
          conflicts: 0,
          enabled: false,
        },
      ],
    });
    renderAt("/settings/sync-links");
    expect(await screen.findByText(/No sync can run yet/)).toBeTruthy();
    expect(screen.getAllByText(/This link can't run: its host isn't listed/)).toHaveLength(3);
    expect(screen.getByText(/stopped\. The other install refused its key/)).toBeTruthy();
    expect(screen.getByText(/stopped\. The reason given: remote_list\./)).toBeTruthy();
    expect(screen.getByText("It hasn't run yet.")).toBeTruthy();
    // A link that is off has nothing to run.
    const run = screen.getByRole<HTMLButtonElement>("button", { name: "Run Invented school now" });
    expect(run.disabled).toBe(true);
  });

  it("ask for a recent sign-in, then finish what was asked", async () => {
    let fresh = false;
    const sent = server({
      routes: {
        [`POST /api/system/sync-keys/${KEY.id}/revoke`]: () =>
          fresh ? [200, { key: KEY }] : [403, { error: "reauthentication_required" }],
        "POST /api/reauthenticate": () => {
          fresh = true;
          return [200, {}];
        },
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    await user.click(await screen.findByRole("button", { name: `Revoke the key for ${KEY.name}` }));
    await user.click(screen.getByRole("button", { name: "Revoke it" }));
    await user.type(await screen.findByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(sent.filter((s) => s.path.endsWith("/revoke"))).toHaveLength(2);
    });
    await screen.findByText(`The key for ${KEY.name} is revoked.`);
  });

  it("say when a link changed meanwhile", async () => {
    server({
      routes: { [`POST /api/system/sync-links/${LINK.id}`]: [409, { error: "version_conflict" }] },
    });
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    await user.click(await screen.findByRole("button", { name: "Run Invented museum now" }));
    expect(await screen.findByText(/The link changed meanwhile/)).toBeTruthy();
  });
  it("drop a link waiting for the password when its form is changed (S-1843)", async () => {
    server({
      routes: { "POST /api/system/sync-links": [403, { error: "reauthentication_required" }] },
    });
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    const form = await screen.findByRole("form", { name: "Make a link" });
    const [named, address] = within(form).getAllByRole("textbox");
    if (named === undefined || address === undefined) throw new Error("no boxes");
    await user.type(named, "Invented museum");
    await user.type(address, "https://museum.example.org");
    await user.type(within(form).getByLabelText(/key/i, { selector: "input" }), REMOTE);
    await user.click(within(form).getByRole("button", { name: /Choose/ }));
    await user.click(await screen.findByRole("option", { name: /Invented ferry records/ }));
    await user.click(within(form).getByRole("button", { name: "Make the link" }));
    expect(await screen.findByLabelText("Your password")).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: /Which way/ }));
    await user.click(
      await screen.findByRole("option", { name: "Only from the other install to here" }),
    );
    expect(screen.queryByLabelText("Your password")).toBeNull();
  });

  it("keep one link's open form when another is turned off, and don't write over a change made meanwhile (S-1847)", async () => {
    const other = { ...LINK, id: "9150a37e-adbf-4a2b-8c3d-5e6f708192a3", name: "Invented school" };
    let version = 7;
    const sent = server({
      routes: {
        "GET /api/system/sync-links": () => [
          200,
          { links: [{ ...LINK, version }, other], hostsAllowed: ["museum.example.org"] },
        ],
        [`POST /api/system/sync-links/${other.id}`]: () => {
          // Someone else changes the first link in the meantime.
          version = 8;
          return [200, { link: other }];
        },
        [`POST /api/system/sync-links/${LINK.id}`]: [409, { error: "version_conflict" }],
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/sync-links");
    await user.click(await screen.findByRole("button", { name: "Change Invented museum" }));
    await user.click(screen.getByRole("button", { name: "Turn off Invented school" }));
    await screen.findByText(/Nothing is copied until it is turned on/);
    const form = screen.getByRole("form", { name: "Change Invented museum" });
    await user.click(within(form).getByRole("button", { name: "Save the change" }));
    expect(await screen.findByText(/The link changed meanwhile/)).toBeTruthy();
    expect(sent.find((s) => s.path.endsWith(LINK.id))?.body).toMatchObject({ version: 7 });
    // Opened again, it starts from the link as it is now.
    expect(screen.queryByRole("form", { name: "Change Invented museum" })).toBeNull();
  });
});

describe("linkHostListed", () => {
  it("matches the host and port as the server's run does", () => {
    expect(linkHostListed("https://a.example.org/oculus", ["a.example.org"])).toBe(true);
    expect(linkHostListed("https://a.example.org:8443", ["a.example.org"])).toBe(false);
    expect(linkHostListed("https://a.example.org:8443", ["a.example.org:8443"])).toBe(true);
    expect(linkHostListed("https://b.example.org", ["a.example.org"])).toBe(false);
    expect(linkHostListed("not an address", ["a.example.org"])).toBe(false);
  });
});
