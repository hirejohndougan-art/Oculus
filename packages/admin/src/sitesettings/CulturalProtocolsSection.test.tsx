// @vitest-environment jsdom
// Site settings › Visitor groups and Cultural protocols (T-172d, D-507): a
// site manager adds a group and a strict protocol naming it (sent as the
// service takes them); someone else sees neither section. Every name is
// invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { CulturalProtocolsSection } from "./CulturalProtocolsSection";

const GROUPS = `/api/sites/${SITE_1}/visitor-groups`;
const PROTOCOLS = `/api/sites/${SITE_1}/cultural-protocols`;
const SIGN_IN = `/api/sites/${SITE_1}/visitor-sign-in`;
const PROVIDERS = `/api/sites/${SITE_1}/visitor-providers`;
/** Google's and Microsoft's sign-in, neither set up (S-655). */
const NO_PROVIDERS = {
  canEdit: false,
  providers: (["google", "microsoft"] as const).map((provider) => ({
    provider,
    ready: false,
    on: false,
    callback: null,
  })),
};
const CLAN = "00000000-0000-4000-8000-0000000000d1";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <CulturalProtocolsSection siteId={SITE_1} />
    </QueryClientProvider>,
  );
}

const clan = {
  id: CLAN,
  name: "Invented Clan",
  kind: "community",
  description: "",
  protocolCount: 0,
};

describe("CulturalProtocolsSection", () => {
  it("adds a group, then a protocol for that group only", async () => {
    let groups: unknown[] = [];
    let protocols: unknown[] = [];
    const sent = fakeServer({
      [`GET ${GROUPS}`]: () => [200, { groups }],
      [`GET ${PROTOCOLS}`]: () => [200, { protocols }],
      [`GET ${PROVIDERS}`]: [200, NO_PROVIDERS],
      [`GET ${SIGN_IN}`]: [200, { on: false, email: true }],
      [`POST ${GROUPS}`]: () => {
        groups = [clan];
        return [201, { groups }];
      },
      [`POST ${PROTOCOLS}`]: () => {
        protocols = [
          {
            id: "00000000-0000-4000-8000-0000000000e2",
            name: "Clan only",
            description: "",
            access: "strict",
            groupIds: [CLAN],
            season: null,
            recordCount: 0,
          },
        ];
        return [201, { protocols }];
      },
    });
    show();
    expect(await screen.findByText("This site has no visitor groups yet.")).toBeTruthy();
    const groupsPanel = screen.getByRole("region", { name: "Visitor groups" });
    await userEvent.type(
      within(groupsPanel).getByRole("textbox", { name: /^Name/ }),
      "Invented Clan",
    );
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Kind of group" }),
      "community",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add group" }));
    await waitFor(() => {
      expect(screen.getAllByText("Invented Clan").length).toBeGreaterThan(0);
    });
    expect(
      sent.find((s) => s.method === "POST" && s.path.endsWith("visitor-groups"))?.body,
    ).toEqual({ name: "Invented Clan", kind: "community", description: "" });
    const protocolsPanel = screen.getByRole("region", { name: "Cultural protocols" });
    await userEvent.type(
      within(protocolsPanel).getByRole("textbox", { name: /^Name/ }),
      "Clan only",
    );
    await userEvent.click(screen.getByRole("radio", { name: /Named groups only/ }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Invented Clan" }));
    await userEvent.click(screen.getByRole("button", { name: "Add protocol" }));
    await waitFor(() => {
      expect(screen.getByText("Clan only")).toBeTruthy();
    });
    expect(
      sent.find((s) => s.method === "POST" && s.path.endsWith("cultural-protocols"))?.body,
    ).toEqual({
      name: "Clan only",
      access: "strict",
      groupIds: [CLAN],
      season: null,
      description: "",
    });
  });

  it("lets visitors sign in, and says what a protocol then means (T-172c)", async () => {
    let on = false;
    const sent = fakeServer({
      [`GET ${GROUPS}`]: [200, { groups: [] }],
      [`GET ${PROTOCOLS}`]: [200, { protocols: [] }],
      [`GET ${PROVIDERS}`]: [200, NO_PROVIDERS],
      [`GET ${SIGN_IN}`]: () => [200, { on, email: false }],
      [`PUT ${SIGN_IN}`]: (asked) => {
        on = (asked.body as { on: boolean }).on;
        return [200, { on, email: false }];
      },
    });
    show();
    expect(await screen.findByText("Visitors can't sign in.")).toBeTruthy();
    expect(screen.getByText(/This server can't send email yet/)).toBeTruthy();
    expect(screen.getByText(/Visitors can't sign in yet, so a record/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Let visitors sign in" }));
    expect(await screen.findByText("Visitors can sign in.")).toBeTruthy();
    expect(screen.getByText(/Signed-in visitors in the right groups see/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ on: true });
  });

  it("adds a member by email address, makes them a steward and takes them out (T-172c)", async () => {
    const MEMBERS = `${GROUPS}/${CLAN}/members`;
    const ada = { visitorId: "00000000-0000-4000-8000-0000000000f3", email: "ada@example.org" };
    let members: unknown[] = [];
    const sent = fakeServer({
      [`GET ${GROUPS}`]: [200, { groups: [clan] }],
      [`GET ${PROTOCOLS}`]: [200, { protocols: [] }],
      [`GET ${PROVIDERS}`]: [200, NO_PROVIDERS],
      [`GET ${SIGN_IN}`]: [200, { on: true, email: true }],
      [`GET ${MEMBERS}`]: () => [200, { members }],
      [`POST ${MEMBERS}`]: () => {
        members = [{ ...ada, steward: false }];
        return [201, { members }];
      },
      [`PUT ${MEMBERS}/${ada.visitorId}`]: () => {
        members = [{ ...ada, steward: true }];
        return [200, { members }];
      },
      [`DELETE ${MEMBERS}/${ada.visitorId}`]: () => {
        members = [];
        return [200, { members }];
      },
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Members of Invented Clan" }));
    const list = await screen.findByRole("group", { name: "Members of Invented Clan" });
    expect(within(list).getByText("This group has no members yet.")).toBeTruthy();
    await userEvent.type(within(list).getByRole("textbox"), "ada@example.org");
    await userEvent.click(within(list).getByRole("button", { name: "Add member" }));
    await userEvent.click(
      await within(list).findByRole("button", { name: "Make ada@example.org a steward" }),
    );
    expect(
      await within(list).findByRole("button", { name: "Stop ada@example.org being a steward" }),
    ).toBeTruthy();
    await userEvent.click(within(list).getByRole("button", { name: "Remove ada@example.org" }));
    expect(await within(list).findByText("This group has no members yet.")).toBeTruthy();
    expect(sent.filter((s) => s.method !== "GET").map((s) => [s.method, s.body])).toEqual([
      ["POST", { email: "ada@example.org" }],
      ["PUT", { steward: true }],
      ["DELETE", undefined],
    ]);
  });

  it("shows nothing to someone who doesn't manage the site", async () => {
    fakeServer({
      [`GET ${GROUPS}`]: [404, { error: "not_found" }],
      [`GET ${PROTOCOLS}`]: [404, { error: "not_found" }],
    });
    const { container } = show();
    await waitFor(() => {
      expect(container.innerHTML).toBe("");
    });
  });

  it("leaves a group removed meanwhile out of both forms (S-1779)", async () => {
    const OTHER = "00000000-0000-4000-8000-0000000000d2";
    const other = { ...clan, id: OTHER, name: "Invented Elders" };
    let groups: unknown[] = [clan, other];
    const sent = fakeServer({
      [`GET ${GROUPS}`]: () => [200, { groups }],
      [`GET ${PROTOCOLS}`]: [200, { protocols: [] }],
      [`GET ${PROVIDERS}`]: [200, NO_PROVIDERS],
      [`GET ${SIGN_IN}`]: [200, { on: false, email: true }],
      [`DELETE ${GROUPS}/${CLAN}`]: () => {
        groups = [other];
        return [200, { removed: true }];
      },
      [`POST ${PROTOCOLS}`]: [201, { protocols: [] }],
    });
    show();
    const panel = await screen.findByRole("region", { name: "Cultural protocols" });
    await userEvent.type(within(panel).getByRole("textbox", { name: /^Name/ }), "Elders only");
    await userEvent.click(screen.getByRole("radio", { name: /Named groups only/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Invented Clan" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Invented Elders" }));
    // Being changed when it is removed: the form goes back to a new one.
    await userEvent.click(screen.getByRole("button", { name: "Change Invented Clan" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Invented Clan" }));
    expect(await screen.findByRole("button", { name: "Add group" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Invented Clan" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add protocol" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({ groupIds: [OTHER] });
    });
  });
});
