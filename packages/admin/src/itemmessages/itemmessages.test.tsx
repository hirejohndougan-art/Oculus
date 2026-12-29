// @vitest-environment jsdom
// A site's Item messages (T-196b): urgent first as the server lists them,
// the kind, the item linked here and on the public site, the sender's
// details and the message as text; marking, a note saved, delete asked
// first; the managers-only note on 404; a record's count only when it has
// messages. Every name and address is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MemoryRouter,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  useLocation,
} from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, type Handler, type Reply } from "../testing.fixtures";
import { ItemMessages } from "./ItemMessages";
import { ItemMessageCount } from "./lazy";
import { fromItemMessage } from "../records/RecordEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RECORD = "11111111-1111-4111-8111-111111111111";
const M1 = "22222222-2222-4222-8222-222222222222";
const M2 = "33333333-3333-4333-8333-333333333333";

const message = (over: Record<string, unknown>) => ({
  id: M1,
  siteId: SITE_1,
  recordId: RECORD,
  recordTitle: "Invented <picnic> photograph",
  kind: "know_more",
  urgent: false,
  senderName: "Invented Visitor",
  senderEmail: "visitor@example.org",
  senderPhone: "409 555 0100",
  message: "My great-aunt <Edna> is on the left.",
  howKnown: "Family album",
  receivedAt: "2026-12-14T10:00:00.000000Z",
  state: "new",
  stateChangedBy: null,
  stateChangedAt: null,
  note: null,
  noteBy: null,
  noteAt: null,
  ...over,
});

const LIST = `/api/sites/${SITE_1}/item-messages?limit=25&state=new`;
const ACCESS = `/api/sites/${SITE_1}/item-message-access`;
const READERS = `/api/sites/${SITE_1}/item-message-readers`;
const MANAGER: Reply = [200, { read: true, manage: true }];
const READER: Reply = [200, { read: true, manage: false }];
const U1 = "44444444-4444-4444-8444-444444444444";
const U2 = "55555555-5555-4555-8555-555555555555";

function show(routes: Record<string, Reply | Handler>, path = "") {
  const sent = fakeServer(routes);
  const context = {
    me: me([
      {
        siteId: SITE_1,
        organizationId: ORG_A,
        siteName: "Invented Archive",
        organizationName: "Invented Society",
        publicOrigin: "https://archive.example",
      },
    ]),
  };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={context} />,
        children: [{ path: "sites/:siteId/item-messages", element: <ItemMessages /> }],
      },
    ],
    { initialEntries: [`/sites/${SITE_1}/item-messages${path}`] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return sent;
}

describe("ItemMessages", () => {
  it("lists the messages with the item, the sender and the message as text", async () => {
    show({
      [`GET ${LIST}`]: [
        200,
        {
          messages: [message({ id: M2, kind: "privacy", urgent: true }), message({})],
          next: null,
        },
      ],
    });
    expect(
      await screen.findByRole("heading", { name: /Privacy or takedown request/ }),
    ).toBeTruthy();
    expect(screen.getAllByText("Urgent")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: /Knows more about it/ })).toBeTruthy();
    const links = screen.getAllByRole("link", { name: "Invented <picnic> photograph" });
    expect(links[0]?.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${RECORD}`);
    expect(
      screen.getAllByRole("link", { name: "On the public site" })[0]?.getAttribute("href"),
    ).toBe(`https://archive.example/records/${RECORD}`);
    expect(screen.getAllByText("visitor@example.org")).toHaveLength(2);
    expect(screen.getAllByText("My great-aunt <Edna> is on the left.")).toHaveLength(2);
    expect(screen.getAllByText("Family album")).toHaveLength(2);
  });

  it("offers the visitor's file as a download, or says why not yet (T-196c2)", async () => {
    show({
      [`GET ${LIST}`]: [
        200,
        {
          messages: [
            message({
              id: M2,
              file: {
                name: "aunt <edna>.pdf",
                size: 2_621_440,
                mediaType: "application/pdf",
                scan: "clean",
              },
            }),
            message({
              file: { name: "picnic.jpg", size: 2048, mediaType: "image/jpeg", scan: "pending" },
            }),
          ],
          next: null,
        },
      ],
    });
    const link = await screen.findByRole("link", { name: "Download aunt <edna>.pdf (2.5 MB)" });
    expect(link.getAttribute("href")).toBe(`/api/sites/${SITE_1}/item-messages/${M2}/file`);
    expect(link.hasAttribute("download")).toBe(true);
    expect(
      screen.getByText("picnic.jpg: being scanned for viruses. Try again in a few minutes."),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: /picnic\.jpg/ })).toBeNull();
  });

  it("marks one, saves a note and deletes after asking", async () => {
    const user = userEvent.setup();
    const sent = show({
      [`GET ${LIST}`]: [200, { messages: [message({})], next: null }],
      [`GET ${ACCESS}`]: MANAGER,
      [`PUT /api/sites/${SITE_1}/item-messages/${M1}`]: (s) => [
        200,
        { message: message({ ...(s.body as object) }) },
      ],
      [`DELETE /api/sites/${SITE_1}/item-messages/${M1}`]: [204, undefined],
    });
    await user.click(await screen.findByRole("button", { name: "Mark as answered" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ state: "answered" });
    await user.type(screen.getByLabelText("Note for staff"), "Phoned back.");
    await user.click(screen.getByRole("button", { name: "Save the note" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    expect(sent.filter((s) => s.method === "PUT")[1]?.body).toEqual({ note: "Phoned back." });
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Yes, delete it" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });

  it("keeps a note typed but not saved when the message is marked (S-1758)", async () => {
    const user = userEvent.setup();
    const sent = show({
      [`GET ${LIST}`]: [200, { messages: [message({})], next: null }],
      [`GET ${ACCESS}`]: MANAGER,
      [`PUT /api/sites/${SITE_1}/item-messages/${M1}`]: (s) => [
        200,
        { message: message({ ...(s.body as object) }) },
      ],
    });
    await user.type(await screen.findByLabelText("Note for staff"), "Phoned back.");
    await user.click(screen.getByRole("button", { name: "Mark as answered" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        state: "answered",
        note: "Phoned back.",
      });
    });
  });

  it("takes the item of an urgent report off the public sites in one step, after asking", async () => {
    const user = userEvent.setup();
    const sent = show({
      [`GET ${LIST}`]: [
        200,
        { messages: [message({ kind: "privacy", urgent: true })], next: null },
      ],
      [`GET /api/records/${RECORD}`]: [200, { version: 4, state: "published" }],
      [`POST /api/records/${RECORD}/withdraw`]: [200, { version: 5, state: "withdrawn" }],
    });
    await user.click(
      await screen.findByRole("button", { name: "Take the item off the public sites" }),
    );
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Yes, unpublish it" }));
    expect(
      await screen.findByText("The item is off the public sites. Its change log says why."),
    ).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.headers["If-Match"] ?? post?.headers["if-match"]).toBe('"v4"');
    expect(post?.body).toEqual({
      reason:
        "Unpublished while staff look into a report from the public: Privacy or takedown request.",
    });
  });

  it("offers no unpublishing for a message that isn't urgent", async () => {
    show({ [`GET ${LIST}`]: [200, { messages: [message({})], next: null }] });
    expect(await screen.findByRole("heading", { name: /Knows more about it/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take the item off the public sites" })).toBeNull();
  });

  it("shows one item's messages from a record's page, and says when only managers may read", async () => {
    const sent = show(
      {
        [`GET /api/sites/${SITE_1}/item-messages?limit=25&record=${RECORD}`]: [
          404,
          { error: "not_found" },
        ],
      },
      `?record=${RECORD}`,
    );
    expect(
      await screen.findByText(
        "Only this site’s managers, system managers and the people the managers choose can read its item messages.",
      ),
    ).toBeTruthy();
    expect(
      sent.some((s) => s.path === `/api/sites/${SITE_1}/item-messages?limit=25&record=${RECORD}`),
    ).toBe(true);
  });

  it("lets a chosen reader mark and note, with no Delete and no readers list (T-196c5)", async () => {
    const sent = show({
      [`GET ${LIST}`]: [200, { messages: [message({})], next: null }],
      [`GET ${ACCESS}`]: READER,
    });
    expect(await screen.findByRole("button", { name: "Mark as answered" })).toBeTruthy();
    await waitFor(() => {
      expect(sent.some((s) => s.path === ACCESS)).toBe(true);
    });
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Who else reads these" })).toBeNull();
    expect(sent.some((s) => s.path === READERS)).toBe(false);
  });

  it("lets a manager choose who else reads them, and stop them (T-196c5)", async () => {
    const user = userEvent.setup();
    const kim = { userId: U1, displayName: "Invented Kim", email: "kim@example.org" };
    const lee = { userId: U2, displayName: "Invented Lee", email: "lee@example.org" };
    const sent = show({
      [`GET ${LIST}`]: [200, { messages: [], next: null }],
      [`GET ${ACCESS}`]: MANAGER,
      [`GET ${READERS}`]: [
        200,
        { readers: [{ ...kim, addedAt: "2026-12-14T10:00:00.000000Z" }], candidates: [kim, lee] },
      ],
      [`DELETE ${READERS}/${U1}`]: [200, { readers: [], candidates: [kim, lee] }],
      [`PUT ${READERS}/${U2}`]: [
        200,
        { readers: [{ ...lee, addedAt: "2026-12-15T10:00:00.000000Z" }], candidates: [kim, lee] },
      ],
    });
    expect(await screen.findByRole("heading", { name: "Who else reads these" })).toBeTruthy();
    expect(screen.getByText("Invented Kim (kim@example.org)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop Invented Kim reading these" }));
    expect(
      await screen.findByText("Invented Kim no longer reads this site’s item messages."),
    ).toBeTruthy();
    expect(screen.getByText("No one else is chosen.")).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE" && s.path === `${READERS}/${U1}`)).toBe(true);
    // The add button waits for a choice.
    expect(
      screen.getByRole("button", { name: "Let them read these" }).hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("from a message to the tagger and a person record (T-196c4)", () => {
  it("links to the record's tagger with the message, and starts a person record with the name", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      [`GET ${LIST}`]: [200, { messages: [message({})], next: null }],
      [`GET ${ACCESS}`]: READER,
    });
    const context = {
      me: me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented Archive",
          organizationName: "Invented Society",
          publicOrigin: null,
        },
      ]),
    };
    function Started() {
      const location = useLocation();
      return <p>{`new ${location.search} ${JSON.stringify(location.state)}`}</p>;
    }
    const router = createMemoryRouter(
      [
        {
          element: <Outlet context={context} />,
          children: [
            { path: "sites/:siteId/item-messages", element: <ItemMessages /> },
            { path: "sites/:siteId/records/new", element: <Started /> },
          ],
        },
      ],
      { initialEntries: [`/sites/${SITE_1}/item-messages`] },
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const tagLink = await screen.findByRole("link", {
      name: "Tag people in its photos, with this message beside them",
    });
    expect(tagLink.getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${RECORD}?itemMessage=${M1}`,
    );
    await user.click(screen.getByRole("button", { name: "Make a person record for the sender" }));
    expect(
      await screen.findByText(`new ?kind=agent {"fromItemMessage":{"name":"Invented Visitor"}}`),
    ).toBeTruthy();
    // Only the name travels: never the email or phone.
    expect(screen.queryByText(/visitor@example.org/)).toBeNull();
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe("the email setting (T-196c3)", () => {
  it("lets a manager turn the email on", async () => {
    const user = userEvent.setup();
    const ALERTS = `/api/sites/${SITE_1}/item-message-alerts`;
    const sent = show({
      [`GET ${LIST}`]: [200, { messages: [], next: null }],
      [`GET ${ACCESS}`]: MANAGER,
      [`GET ${ALERTS}`]: [200, { emailManagers: false }],
      [`PUT ${ALERTS}`]: (s) => [200, s.body],
    });
    const box = await screen.findByRole("checkbox", {
      name: "Email this site’s managers when visitors send messages",
    });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(box);
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ emailManagers: true });
    });
    await waitFor(() => {
      expect((box as HTMLInputElement).checked).toBe(true);
    });
  });

  it("isn't offered to a chosen reader", async () => {
    show({
      [`GET ${LIST}`]: [200, { messages: [], next: null }],
      [`GET ${ACCESS}`]: READER,
    });
    expect(await screen.findByText("Nothing new.", { exact: false })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("ItemMessageCount", () => {
  function count(reply: Reply) {
    fakeServer({ [`GET /api/records/${RECORD}/item-messages/count`]: reply });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <ItemMessageCount siteId={SITE_1} recordId={RECORD} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("links to the record's messages when it has some", async () => {
    count([200, { all: 3, unread: 1 }]);
    expect(await screen.findByText(/3 messages from the public \(1 new\)/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Read them" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/item-messages?record=${RECORD}`,
    );
  });

  it("shows nothing when it has none", async () => {
    count([200, { all: 0, unread: 0 }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/from the public/)).toBeNull();
  });
});

describe("fromItemMessage (T-196c4)", () => {
  it("takes the sender's name only, and nothing else", () => {
    expect(fromItemMessage({ fromItemMessage: { name: "Invented Visitor" } })).toBe(
      "Invented Visitor",
    );
    expect(fromItemMessage({ fromItemMessage: { name: "" } })).toBeUndefined();
    expect(fromItemMessage({ fromItemMessage: { name: 3 } })).toBeUndefined();
    expect(fromItemMessage({ fromItemMessage: { name: "x".repeat(201) } })).toBeUndefined();
    expect(fromItemMessage(null)).toBeUndefined();
    expect(fromItemMessage({ other: true })).toBeUndefined();
  });
});
