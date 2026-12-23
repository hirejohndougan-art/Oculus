// @vitest-environment jsdom
// Settings › Sync conflicts (T-162d, D-492): a link's records changed on both
// installs, each compared field by field, kept one way or the other after
// asking (the hashes read sent back with the confirmation); copies that keep
// failing, tried again; a one-way link can't keep the version it can't
// carry; names and values shown as text.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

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
const LINK = "2b9a7c1e-4d5f-4a6b-8c7d-9e0f1a2b3c4d";
const RECORD = "3c0b8d2f-5e6a-4b7c-9d8e-0f1a2b3c4d5e";
const FAILING = "4d1c9e3a-6f7b-4c8d-8e9f-1a2b3c4d5e6f";
const HASH_HERE = "a".repeat(64);
const HASH_THERE = "b".repeat(64);
const OTHER = "Invented harbour <img src=x onerror=alert(1)>";

const conflict = (chosen: null | { keep: string; chosenAt: string }) => ({
  recordId: RECORD,
  title: "An invented brass compass",
  localVersion: 4,
  localHash: HASH_HERE,
  remoteVersion: 3,
  remoteHash: HASH_THERE,
  agreedHash: null,
  foundAt: "2026-12-14T20:00:00.000Z",
  chosen,
});

function server(direction: "both" | "pull" = "both") {
  let chosen: null | { keep: string; chosenAt: string } = null;
  let retried = false;
  const sent = fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/system/sync-links": [
      200,
      { links: [{ id: LINK, name: OTHER, conflicts: 1 }], hostsAllowed: [] },
    ],
    [`GET /api/system/sync-links/${LINK}/conflicts`]: () => [
      200,
      {
        linkId: LINK,
        name: OTHER,
        direction,
        conflicts: [conflict(chosen)],
        failures: retried
          ? []
          : [
              {
                recordId: FAILING,
                title: "An invented sextant",
                failures: 3,
                code: "review_required",
                failedAt: "2026-12-14T20:00:00.000Z",
                excluded: true,
              },
            ],
      },
    ],
    [`GET /api/system/sync-links/${LINK}/conflicts/${RECORD}`]: () => [
      200,
      {
        linkId: LINK,
        name: OTHER,
        direction,
        conflict: conflict(chosen),
        here: {
          deleted: false,
          version: 4,
          hash: HASH_HERE,
          content: { title: "An invented brass compass, here", kind: "object" },
        },
        there: {
          deleted: false,
          version: 3,
          hash: HASH_THERE,
          content: { title: "An invented brass compass <b>there</b>", kind: "object" },
          changed: false,
        },
        differences: ["title"],
      },
    ],
    [`POST /api/system/sync-links/${LINK}/conflicts/${RECORD}`]: () => {
      chosen = { keep: "there", chosenAt: "2026-12-14T21:00:00.000Z" };
      return [200, { conflict: conflict(chosen) }];
    },
    [`POST /api/system/sync-links/${LINK}/failures/${FAILING}/retry`]: () => {
      retried = true;
      return [200, { recordId: FAILING, retried: true }];
    },
  });
  return sent;
}

describe("the Sync conflicts settings", () => {
  it("is a tab of System settings", async () => {
    fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/sync-links": [200, { links: [], hostsAllowed: [] }],
    });
    renderAt("/settings/sync-conflicts");
    const tab = await screen.findByRole("tab", { name: "Sync conflicts" });
    expect(tab.getAttribute("href")).toBe("/settings/sync-conflicts");
    expect(await screen.findByText(/has no sync links/)).toBeTruthy();
  });

  it("compares a conflict field by field and keeps the other install's version after asking", async () => {
    const sent = server();
    const user = userEvent.setup();
    const { container } = renderAt("/settings/sync-conflicts");
    expect(await screen.findByText("An invented brass compass")).toBeTruthy();
    expect(screen.getByText("Needs your choice")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Compare the versions of An invented brass compass" }),
    );
    expect(await screen.findByText("An invented brass compass, here")).toBeTruthy();
    expect(screen.getByText("An invented brass compass <b>there</b>")).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "title" })).toBeTruthy();
    // Names and values as text, never markup.
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    await user.click(screen.getByRole("button", { name: `Keep ${OTHER}'s version` }));
    // Asked first: nothing sent yet.
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(
      await screen.findByText(`Chosen. ${OTHER}'s version comes here at the next run.`),
    ).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      keep: "there",
      localHash: HASH_HERE,
      remoteHash: HASH_THERE,
      confirm: true,
    });
    expect(
      await screen.findByText(`Keeping ${OTHER}'s version: brought here at the next run`),
    ).toBeTruthy();
  });

  it("lists a copy that keeps failing and tries it again", async () => {
    const sent = server();
    const user = userEvent.setup();
    renderAt("/settings/sync-conflicts");
    expect(await screen.findByText("3, left out until tried again")).toBeTruthy();
    expect(screen.getByText("review_required")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try An invented sextant again" }));
    expect(
      await screen.findByText("An invented sextant will be tried again at the next run."),
    ).toBeTruthy();
    expect(
      sent.some((s) => s.path === `/api/system/sync-links/${LINK}/failures/${FAILING}/retry`),
    ).toBe(true);
    expect(await screen.findByText("No copy is failing.")).toBeTruthy();
  });

  it("can't keep this install's version on a link that only pulls", async () => {
    server("pull");
    const user = userEvent.setup();
    renderAt("/settings/sync-conflicts");
    await user.click(
      await screen.findByRole("button", {
        name: "Compare the versions of An invented brass compass",
      }),
    );
    const mine = await screen.findByRole("button", { name: "Keep this install's version" });
    expect(mine.hasAttribute("disabled") || mine.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    expect(screen.getByText(/only pulls from/)).toBeTruthy();
  });

  it("shows copies waiting for review, and that a rejected version can't be kept", async () => {
    const held = { ...conflict(null), rejected: "here" };
    fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/sync-links": [
        200,
        { links: [{ id: LINK, name: OTHER, conflicts: 1 }], hostsAllowed: [] },
      ],
      [`GET /api/system/sync-links/${LINK}/conflicts`]: [
        200,
        {
          linkId: LINK,
          name: OTHER,
          direction: "both",
          conflicts: [held],
          failures: [],
          reviews: [
            {
              recordId: FAILING,
              title: "An invented sextant",
              side: "there",
              state: "waiting",
              firstAt: "2026-12-23T09:30:00.000Z",
            },
          ],
        },
      ],
      [`GET /api/system/sync-links/${LINK}/conflicts/${RECORD}`]: [
        200,
        {
          conflict: held,
          here: { deleted: false, content: { title: "Here" } },
          there: { deleted: false, content: { title: "There" } },
          differences: ["title"],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/sync-conflicts");
    expect(
      await screen.findByText(`${OTHER}'s version was rejected in review here: needs your choice`),
    ).toBeTruthy();
    expect(screen.getByText("An invented sextant")).toBeTruthy();
    expect(screen.getByText("2026-12-23 09:30")).toBeTruthy();
    expect(screen.getByText(new RegExp("review queue. It is saved there once"))).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Compare the versions of An invented brass compass" }),
    );
    const theirs = await screen.findByRole<HTMLButtonElement>("button", {
      name: `Keep ${OTHER}'s version`,
    });
    expect(theirs.disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Keep this install's version" })
        .disabled,
    ).toBe(false);
  });
});
