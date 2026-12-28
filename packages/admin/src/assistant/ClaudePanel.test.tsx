// @vitest-environment jsdom
// The Claude panel's conversation (T-107c, S-1500): a file added after a
// reload never takes an earlier one's name, a Confirm that failed says so,
// and an answer never shows over another conversation. All names invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Handler,
  type Reply,
} from "../testing.fixtures";
import { openClaude } from "./ClaudePanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ONE = "0b9e6f3a-8c1d-4e2f-9a7b-1c2d3e4f5a61";
const TWO = "0b9e6f3a-8c1d-4e2f-9a7b-1c2d3e4f5a62";
const said = (role: "user" | "assistant", text: string) => ({
  role,
  content: [{ type: "text", text }],
});
const conversation = (id: string, messages: unknown[], pending: unknown = null) => ({
  conversationId: id,
  version: 3,
  messages,
  pending,
});
const waiting = {
  id: "0b9e6f3a-8c1d-4e2f-9a7b-1c2d3e4f5a63",
  calls: [
    { toolUseId: "t1", tool: "create_record", kind: "change", input: { draft: { title: "Jug" } } },
  ],
};

async function open(routes: Record<string, Reply | Handler>) {
  Element.prototype.scrollIntoView = () => undefined;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/assistant/me": [200, { enabled: true, level: { reach: "system" } }],
    "GET /api/connector/connections": [200, { connections: [] }],
    "GET /api/assistant/conversations": [
      200,
      {
        conversations: [
          { id: ONE, title: "The first talk" },
          { id: TWO, title: "The second talk" },
        ],
      },
    ],
    ...routes,
  });
  renderAt("/claude-connections");
  await screen.findByRole("button", { name: "Claude" });
  openClaude(ONE);
  return { sent, panel: within(await screen.findByRole("complementary", { name: "Claude" })) };
}

describe("the Claude panel's conversation (S-1500)", () => {
  it("names a new file past those the conversation already has", async () => {
    const before = said("user", 'Attach it.\n\n[Files added to this conversation: a1 = "old.jpg"]');
    const { sent, panel } = await open({
      [`GET /api/assistant/conversations/${ONE}`]: [200, conversation(ONE, [before])],
      [`POST /api/assistant/conversations/${ONE}/messages`]: [200, conversation(ONE, [before])],
    });
    const user = userEvent.setup();
    await panel.findByText(/Attach it/);
    await user.upload(panel.getByLabelText(/Add files/), [
      new File(["x"], "new.jpg", { type: "image/jpeg" }),
      new File(["y"], "newer.jpg", { type: "image/jpeg" }),
    ]);
    await user.type(panel.getByLabelText("Message to Claude"), "And these.");
    await user.click(panel.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(sent.find((s) => s.path.endsWith("/messages"))?.body).toMatchObject({
        attachments: [
          { ref: "a2", name: "new.jpg" },
          { ref: "a3", name: "newer.jpg" },
        ],
      });
    });
  });

  it("says when Confirm failed, and reads again what another window answered", async () => {
    let answered = false;
    const { panel } = await open({
      [`GET /api/assistant/conversations/${ONE}`]: () => [
        200,
        answered
          ? conversation(ONE, [said("user", "Make a jug."), said("assistant", "The jug is made.")])
          : conversation(ONE, [said("user", "Make a jug.")], waiting),
      ],
      [`POST /api/assistant/conversations/${ONE}/decide`]: () => {
        answered = true;
        return [409, { error: "no_such_proposal", issues: [] }];
      },
    });
    const user = userEvent.setup();
    await user.click(await panel.findByRole("button", { name: "Confirm" }));
    expect(await panel.findByRole("alert")).toBeTruthy();
    expect(await panel.findByText("The jug is made.")).toBeTruthy();
    expect(panel.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  it("says what a change is about before Confirm: how many records, their titles, the page and the site (S-1501)", async () => {
    const id = (n: number) => `0b9e6f3a-8c1d-4e2f-9a7b-${String(n).padStart(12, "0")}`;
    const calls = [
      {
        ...{ toolUseId: "t1", tool: "publish_records", kind: "risky" },
        input: { recordIds: [1, 2, 3, 4, 5].map(id), action: "withdraw" },
      },
      {
        ...{ toolUseId: "t2", tool: "file_in_collection", kind: "change" },
        input: { collectionId: id(9), recordIds: [id(1)] },
      },
      {
        ...{ toolUseId: "t3", tool: "save_site_page_draft", kind: "change" },
        input: { siteId: SITE_1, kind: "page", document: { title: "Visit us" } },
      },
    ];
    const titled = (title: string): Reply => [200, { record: { title } }];
    const { panel } = await open({
      [`GET /api/assistant/conversations/${ONE}`]: [
        200,
        conversation(ONE, [said("user", "Tidy up.")], { id: waiting.id, calls }),
      ],
      [`GET /api/records/${id(1)}`]: titled("Jug"),
      [`GET /api/records/${id(2)}`]: titled("Lamp"),
      // One the person may not read.
      [`GET /api/records/${id(3)}`]: [404, { error: "not_found", issues: [] }],
      [`GET /api/records/${id(9)}`]: titled("Kitchen things"),
    });
    const card = within(await panel.findByRole("group", { name: "Changes waiting for you" }));
    expect(
      await card.findByText("5 records: “Jug”, “Lamp”, record 0b9e6f3a… and 2 more"),
    ).toBeTruthy();
    expect(card.getByText(/^Publish records: action: withdraw/)).toBeTruthy();
    expect(await card.findByText("Into “Kitchen things”")).toBeTruthy();
    expect(card.getByText("1 record: “Jug”")).toBeTruthy();
    expect(card.getByText(/^Save site page draft: “Visit us”/)).toBeTruthy();
    expect(card.getByText("On the site Invented archive site")).toBeTruthy();
  });

  it("sends a file once when Confirm runs again after the password", async () => {
    let asks = 0;
    const picture = {
      ...waiting,
      calls: [
        {
          toolUseId: "t9",
          tool: "upload_site_media",
          kind: "upload",
          input: { attachment: "a1", siteId: SITE_1, description: "A jug" },
        },
      ],
    };
    const { sent, panel } = await open({
      [`GET /api/assistant/conversations/${ONE}`]: [200, conversation(ONE, [])],
      [`POST /api/assistant/conversations/${ONE}/messages`]: [200, conversation(ONE, [], picture)],
      [`POST /api/assistant/conversations/${ONE}/decide`]: () => {
        asks += 1;
        return asks === 1
          ? [403, { error: "reauthentication_required" }]
          : [200, conversation(ONE, [said("assistant", "It is added.")])];
      },
      "GET /api/reauthenticate/provider": [200, { provider: null }],
      "POST /api/reauthenticate": [200, {}],
    });
    let uploads = 0;
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = {};
        status = 201;
        responseText = JSON.stringify({ media: { id: "m1" } });
        onload = () => undefined;
        open = () => undefined;
        setRequestHeader = () => undefined;
        send() {
          uploads += 1;
          queueMicrotask(() => {
            this.onload();
          });
        }
      },
    );
    const user = userEvent.setup();
    await user.upload(panel.getByLabelText(/Add files/), new File(["x"], "jug.jpg"));
    await user.type(panel.getByLabelText("Message to Claude"), "Add this to the site.");
    await user.click(panel.getByRole("button", { name: "Send" }));
    await user.click(await panel.findByRole("button", { name: "Confirm" }));
    await user.type(await panel.findByLabelText("Your password"), "an invented password");
    await user.click(panel.getByRole("button", { name: "Confirm and continue" }));
    expect(await panel.findByText("It is added.")).toBeTruthy();
    expect(uploads).toBe(1);
    expect(sent.filter((s) => s.path.endsWith("/decide")).at(-1)?.body).toMatchObject({
      uploads: [{ toolUseId: "t9", fileId: "m1" }],
    });
  });

  it("shows an answer in its own conversation only, and keeps what was typed since", async () => {
    let answer: (() => void) | undefined;
    const { panel } = await open({
      [`GET /api/assistant/conversations/${ONE}`]: [200, conversation(ONE, [])],
      [`GET /api/assistant/conversations/${TWO}`]: [
        200,
        conversation(TWO, [said("assistant", "The second talk's words.")]),
      ],
      [`POST /api/assistant/conversations/${ONE}/messages`]: [
        200,
        conversation(ONE, [said("assistant", "The first talk's answer.")]),
      ],
    });
    // The answer waits until it is let go.
    const answering = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input.endsWith("/messages")) await new Promise<void>((go) => (answer = go));
      return answering(input, init);
    });
    const user = userEvent.setup();
    const words = panel.getByLabelText("Message to Claude");
    await user.type(words, "Find the jug.");
    await user.click(panel.getByRole("button", { name: "Send" }));
    await user.click(panel.getByRole("button", { name: /Conversation/ }));
    await user.click(await screen.findByRole("option", { name: "The second talk" }));
    expect(await panel.findByText("The second talk's words.")).toBeTruthy();
    await user.clear(words);
    await user.type(words, "Something else");
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    answer?.();
    await waitFor(() => {
      expect(panel.queryByText("Claude is working…")).toBeNull();
    });
    expect(panel.queryByText("The first talk's answer.")).toBeNull();
    expect(panel.getByText("The second talk's words.")).toBeTruthy();
    expect((words as HTMLTextAreaElement).value).toBe("Something else");
  });
});
