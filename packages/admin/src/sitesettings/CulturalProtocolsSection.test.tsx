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
});
