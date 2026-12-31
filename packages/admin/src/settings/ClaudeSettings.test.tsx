// @vitest-environment jsdom
// System settings › Claude (T-107c) and Problems (T-107d), and the Claude
// panel's launcher: the switch saved with a key that is never shown again,
// a person's level saved, the panel only for people with a level, and a
// proposed change described in plain words. Every name here is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { describeCall } from "../assistant/ClaudePanel";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
const OFF = {
  settings: { enabled: false, model: "claude-opus-5-5", confirm: "every_change" },
  key: null,
  version: 0,
};
const ON = {
  settings: { enabled: true, model: "claude-opus-5-5", confirm: "every_change" },
  key: { hint: "AbCd", setAt: "2026-12-01T08:00:00.000Z" },
  version: 1,
};
const PERSON = "0b0f7c0e-5d0a-4a54-9a43-2f6f1f1f0002";

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>, person: unknown = admin) {
  return fakeServer({
    "GET /api/me": [200, person],
    "GET /api/assistant/me": [200, { enabled: false, level: { reach: "none" } }],
    "GET /api/assistant/actions": [200, { actions: [], next: null }],
    ...routes,
  });
}

describe("System settings › Claude", () => {
  it("offers the Claude app's extension on the desktop version, once the connector is on", async () => {
    const settings = { ...OFF.settings, connector: true };
    const routes = {
      "GET /api/system/assistant": [200, { ...OFF, settings, version: 1 }] as Reply,
      "GET /api/system/assistant/levels": [200, { people: [] }] as Reply,
      "GET /api/connector/connections": [200, { connections: [] }] as Reply,
    };
    server(routes, { ...admin, opensPublicSites: "desktop" });
    renderAt("/settings/claude");
    const link = await screen.findByRole("link", { name: "Download the Oculus extension" });
    expect(link.getAttribute("href")).toBe("/api/connector/claude-desktop.mcpb");
    expect(screen.queryByText(/Add custom connector/)).toBeNull();
    cleanup();
    server(routes);
    renderAt("/settings/claude");
    expect(await screen.findByText(/Add custom connector/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Download the Oculus extension" })).toBeNull();
  });

  it("turns Claude on with a key, sending it once and never showing it", async () => {
    const sent = server({
      "GET /api/system/assistant": [200, OFF],
      "PUT /api/system/assistant": [200, ON],
      "GET /api/system/assistant/levels": [200, { people: [] }],
    });
    const user = userEvent.setup();
    renderAt("/settings/claude");
    expect(await screen.findByRole("heading", { name: "Claude" })).toBeTruthy();
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Claude" })).toBeTruthy();
    expect(screen.getByText(/sent to Anthropic/)).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Claude is on for this organization" }));
    await user.type(
      screen.getByRole("textbox", { name: "Anthropic API key" }),
      "sk-ant-invented-key-1234",
    );
    await user.click(screen.getByRole("button", { name: "Save Claude settings" }));
    expect(await screen.findByText(/A key ending in AbCd is stored/)).toBeTruthy();
    // Said though the form is made anew at the new version (S-1500).
    expect(screen.getByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      settings: {
        enabled: true,
        model: "claude-opus-5-5",
        confirm: "every_change",
        connector: false,
        serverLogs: false,
      },
      apiKey: "sk-ant-invented-key-1234",
    });
    expect(screen.queryByDisplayValue(/sk-ant/)).toBeNull();
  });

  it("lets Claude read the server's logs only once that is ticked (S-952)", async () => {
    const stored = { ...ON, settings: { ...ON.settings, connector: true } };
    const sent = server({
      "GET /api/system/assistant": [200, stored],
      "PUT /api/system/assistant": [200, { ...stored, version: 2 }],
      "GET /api/system/assistant/levels": [200, { people: [] }],
      "GET /api/system/connections": [200, { connections: [] }],
    });
    const user = userEvent.setup();
    renderAt("/settings/claude");
    const box = await screen.findByRole("checkbox", {
      name: "Claude can read the server's log files",
    });
    expect((box as HTMLInputElement).checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "Save Claude settings" }));
    await vi.waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
        settings: { connector: true, serverLogs: true },
      });
    });
  });

  it("saves a person's level for chosen sites", async () => {
    const sent = server({
      "GET /api/system/assistant": [200, ON],
      "GET /api/system/assistant/levels": [
        200,
        {
          people: [
            {
              userId: PERSON,
              displayName: "Invented Cataloger",
              email: "cataloger@example.org",
              systemManager: false,
              level: { reach: "sites", sites: [SITE_1], abilities: ["read", "catalog"] },
            },
          ],
        },
      ],
      [`PUT /api/system/assistant/levels/${PERSON}`]: [200, { level: { reach: "system" } }],
    });
    const user = userEvent.setup();
    renderAt("/settings/claude");
    expect(await screen.findByText("Invented Cataloger")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Make and change records" })).toHaveProperty(
      "checked",
      true,
    );
    await user.click(screen.getByRole("checkbox", { name: "Upload and attach files" }));
    await user.click(screen.getByRole("button", { name: "Save level for Invented Cataloger" }));
    await vi.waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      level: { reach: "sites", sites: [SITE_1], abilities: ["catalog", "files"] },
    });
  });
});

describe("the Claude panel", () => {
  it("is not offered to someone without a level", async () => {
    server({
      "GET /api/system/assistant": [200, OFF],
      "GET /api/system/assistant/levels": [200, { people: [] }],
    });
    renderAt("/settings/claude");
    await screen.findByRole("heading", { name: "Claude" });
    expect(screen.queryByRole("button", { name: "Claude" })).toBeNull();
  });

  it("is offered to someone with a level", async () => {
    server({
      "GET /api/assistant/me": [200, { enabled: true, level: { reach: "system" } }],
      "GET /api/system/assistant": [200, ON],
      "GET /api/system/assistant/levels": [200, { people: [] }],
    });
    renderAt("/settings/claude");
    expect(await screen.findByRole("button", { name: "Claude" })).toBeTruthy();
  });

  it("describes a proposed change in plain words", () => {
    expect(
      describeCall({
        toolUseId: "t",
        tool: "create_record",
        kind: "change",
        input: { draft: { title: "Invented teapot" } },
      }),
    ).toBe("Create record: “Invented teapot”");
    expect(
      describeCall({
        toolUseId: "t",
        tool: "upload_file",
        kind: "upload",
        input: { attachment: "a1", recordId: "0b0f7c0e-aaaa" },
      }),
    ).toBe("Upload file: file a1, record 0b0f7c0e…");
  });
});

describe("System settings › Problems", () => {
  it("lists problems and runs the checks", async () => {
    const sent = server({
      "GET /api/system/problems": [
        200,
        {
          problems: [
            {
              id: PERSON,
              source: "server",
              place: "createRecord",
              errorName: "TimeLimitError",
              errorCode: "57014",
              frames: ["packages/service/src/service.ts:10"],
              occurrences: 3,
              firstSeen: "2026-12-01T08:00:00.000Z",
              lastSeen: "2026-12-01T09:00:00.000Z",
              state: "open",
              note: null,
              version: 4,
            },
          ],
        },
      ],
      "POST /api/system/problems/checks": [
        200,
        { checks: [{ check: "virus scanning", ok: false, detail: "No virus scanner is set up." }] },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/problems");
    expect(await screen.findByText(/createRecord — TimeLimitError/)).toBeTruthy();
    // Its state in the reader's language, as the list to choose from names it (S-1869).
    expect(screen.getByText(/3 times .* · Open$/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Run the checks now" }));
    expect(await screen.findByText(/No virus scanner is set up/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST" && s.path === "/api/system/problems/checks")).toBe(
      true,
    );
  });
});
