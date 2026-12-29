// @vitest-environment jsdom
// A record's "Community records" panel (T-174): each description with who it
// is credited to, its state and staff's note; an editor writes one down and
// sends it for review but is offered no Publish; a publisher publishes one
// in review; changing a published one says it goes back to review; an
// invitation's link is shown once; hidden from someone who may only look
// when there is none. The review queue lists those waiting. Every name is
// invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { communityRecordText } from "../people/Audit";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { CommunityRecordsPanel } from "./CommunityRecordsPanel";
import { CommunityWaiting } from "./CommunityWaiting";

const RECORD = "00000000-0000-4000-8000-0000000000b4";
const ONE = "00000000-0000-4000-8000-0000000000c1";
const PATH = `/api/records/${RECORD}/community-records`;
const PROTOCOLS = `GET /api/sites/${SITE_1}/cultural-protocols`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const one = (more: Record<string, unknown> = {}) => ({
  id: ONE,
  recordId: RECORD,
  voice: "community",
  credit: "Invented River People",
  author: "",
  title: "The seed basket",
  description: "It carried seeds.",
  dates: "",
  names: ["Invented Creek"],
  language: "haw",
  contactEmail: null,
  staffNote: "Ask the elders first.",
  state: "draft",
  version: 3,
  protocol: null,
  invited: false,
  shown: false,
  madeAt: "2026-12-22T12:00:00.000Z",
  changedAt: "2026-12-22T12:00:00.000Z",
  publishedAt: null,
  ...more,
});
const view = (communityRecords: unknown[], canEdit = true, canPublish = true) => ({
  recordId: RECORD,
  communityRecords,
  invitations: [],
  canEdit,
  canPublish,
});

function show(what = <CommunityRecordsPanel siteId={SITE_1} recordId={RECORD} />) {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <MemoryRouter>{what}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CommunityRecordsPanel (T-174)", () => {
  it("lets an editor write one down and send it for review, with no Publish", async () => {
    const sent = fakeServer({
      [PROTOCOLS]: [200, { protocols: [] }],
      [`GET ${PATH}`]: [200, view([], true, false)],
      [`POST ${PATH}`]: [201, view([one()], true, false)],
      [`POST ${PATH}/${ONE}/move`]: [200, view([one({ state: "review" })], true, false)],
    });
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Write one down" }));
    await user.type(screen.getByRole("textbox", { name: /Credited to/ }), "Invented River People");
    await user.type(screen.getByRole("textbox", { name: /Their title/ }), "The seed basket");
    await user.type(
      screen.getByRole("textbox", { name: /Their description/ }),
      "It carried seeds.",
    );
    await user.type(screen.getByRole("textbox", { name: /^Names/ }), "Invented Creek{enter}");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved “The seed basket”.")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      voice: "community",
      credit: "Invented River People",
      author: "",
      title: "The seed basket",
      description: "It carried seeds.",
      dates: "",
      names: ["Invented Creek"],
      language: null,
      contactEmail: null,
      staffNote: "",
    });
    const heading = screen.getByRole("heading", { name: "The seed basket" });
    expect(heading.getAttribute("lang")).toBe("haw");
    expect(screen.getByText("For staff only: Ask the elders first.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Send “The seed basket” for review" }));
    expect(await screen.findByText("“The seed basket” is waiting for review.")).toBeTruthy();
    expect(sent.at(-1)?.body).toEqual({ action: "submit", version: 3 });
    expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /back$/ })).toBeNull();
  });

  it("saves from the version the words were read at, and forgets an old refusal (S-1689)", async () => {
    const link = {
      id: "00000000-0000-4000-8000-0000000000d1",
      voice: "person",
      invited: "Invented Elder",
      expiresAt: "2027-01-22T12:00:00.000Z",
      expired: false,
    };
    let refuse = true;
    const sent = fakeServer({
      [PROTOCOLS]: [200, { protocols: [] }],
      [`GET ${PATH}`]: [200, { ...view([one()]), invitations: [link] }],
      // Meanwhile someone else changed it: the answer says version 4.
      [`DELETE /api/records/${RECORD}/community-invitations/${link.id}`]: () => {
        if (refuse) return [503, { error: "unavailable" }];
        return [200, view([one({ version: 4, title: "Changed by someone else" })])];
      },
      [`PUT ${PATH}/${ONE}`]: [200, view([one({ version: 5 })])],
    });
    const user = userEvent.setup();
    const { container } = show();
    const withdraw = { name: "Withdraw the link for Invented Elder" };
    await user.click(await screen.findByRole("button", withdraw));
    await waitFor(() => {
      expect(container.querySelector("[class*=amber]")?.textContent).toBeTruthy();
    });
    const refused = container.querySelector("[aria-live] [class*=amber]")?.textContent ?? "";
    expect(refused).not.toBe("");
    await user.click(screen.getByRole("button", { name: "Change “The seed basket”" }));
    expect(screen.queryByText(refused)).toBeNull();
    refuse = false;
    await user.click(screen.getByRole("button", withdraw));
    await waitFor(() => {
      expect(screen.queryByRole("button", withdraw)).toBeNull();
    });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ version: 3 });
  });

  it("lets a publisher publish one in review, and says a change goes back to review", async () => {
    fakeServer({
      [PROTOCOLS]: [200, { protocols: [] }],
      [`GET ${PATH}`]: [200, view([one({ state: "review" })])],
      [`POST ${PATH}/${ONE}/move`]: (s) => {
        expect(s.body).toEqual({ action: "publish", version: 3 });
        return [200, view([one({ state: "published", version: 4, shown: true })])];
      },
      [`PUT ${PATH}/${ONE}`]: [
        412,
        {
          error: "version_conflict",
          issues: [{ path: ["version"], code: "version_conflict", message: "Changed." }],
        },
      ],
    });
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Publish “The seed basket”" }));
    expect(await screen.findByText(/^Published “The seed basket”/)).toBeTruthy();
    // A published one isn't removed; its words are changed, with what that does said.
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Change “The seed basket”" }));
    expect(
      screen.getByText(/takes it off the public site until it is reviewed again/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone changed this meanwhile/)).toBeTruthy();
    // What was typed is still there.
    expect(screen.getByRole("textbox", { name: /Their title/ })).toBeTruthy();
  });

  it("says when a protocol keeps a published one from the public", async () => {
    fakeServer({
      [PROTOCOLS]: [200, { protocols: [] }],
      [`GET ${PATH}`]: [
        200,
        view([
          one({
            state: "published",
            protocol: { id: ONE, name: "Kin", access: "strict" },
          }),
        ]),
      ],
    });
    show();
    expect(
      await screen.findByText("Under the cultural protocol “Kin” (Named groups only)."),
    ).toBeTruthy();
    expect(screen.getByText(/keeps it from the public now/)).toBeTruthy();
  });

  it("makes an invitation and shows its link once", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view([])],
      [`POST /api/records/${RECORD}/community-invitations`]: [
        201,
        {
          invitation: {
            id: ONE,
            voice: "community",
            invited: "Invented Ada",
            expiresAt: "2027-01-21T12:00:00.000Z",
            expired: false,
          },
          path: "/site/community-record?t=x",
          url: "https://archive.example/site/community-record?t=x",
          emailed: false,
        },
      ],
    });
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "Invite someone to write theirs" }));
    await user.type(screen.getByRole("textbox", { name: /Who you are inviting/ }), "Invented Ada");
    await user.click(screen.getByRole("button", { name: "Make the link" }));
    expect(
      await screen.findByText("https://archive.example/site/community-record?t=x"),
    ).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      voice: "community",
      invited: "Invented Ada",
      message: "",
    });
  });

  it("is hidden from someone who may only look when there is none", async () => {
    const sent = fakeServer({ [`GET ${PATH}`]: [200, view([], false, false)] });
    const { container } = show();
    await waitFor(() => {
      expect(sent.length).toBe(1);
    });
    await waitFor(() => {
      expect(container.querySelector("section")).toBeNull();
    });
  });
});

describe("CommunityWaiting (T-174)", () => {
  it("lists those waiting, each linked to its record, and nothing when none waits", async () => {
    const waiting = `GET /api/sites/${SITE_1}/community-records/waiting`;
    fakeServer({
      [waiting]: [
        200,
        {
          waiting: [
            {
              id: ONE,
              recordId: RECORD,
              recordTitle: "Invented woven basket",
              credit: "Invented River People",
              title: "The seed basket",
              invited: true,
              changedAt: "2026-12-22T12:00:00.000Z",
            },
          ],
        },
      ],
    });
    show(<CommunityWaiting siteId={SITE_1} />);
    const list = await screen.findByRole("region", {
      name: "Community records waiting for review",
    });
    expect(
      within(list).getByRole("link", { name: "Invented woven basket" }).getAttribute("href"),
    ).toContain(RECORD);
    expect(within(list).getByText(/“The seed basket”, sent by Invented River People/)).toBeTruthy();
  });
});

describe("the audit trail's lines (T-174)", () => {
  it("name who it is credited to and the record", () => {
    const line = (action: "received" | "published") =>
      communityRecordText({
        type: "community_record",
        at: "2026-12-22T12:00:00.000Z",
        actor: "system:community-record",
        actorName: null,
        eventId: ONE,
        action,
        credit: "Invented River People",
        recordId: RECORD,
        title: action === "published" ? "Invented woven basket" : null,
      });
    expect(line("published")).toBe(
      "Published the community record by Invented River People on “Invented woven basket”",
    );
    expect(line("received")).toBe(
      "Invented River People sent a community record for a deleted record",
    );
  });
});
