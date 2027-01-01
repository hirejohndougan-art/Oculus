// @vitest-environment jsdom
// Clean up removed files (S-052): a tab of System settings; what is waiting
// and its size, from the server's dry run; the button running one step,
// asking for the password and a code again when the server says so; the
// server's refusals in plain words; and nothing for people who aren't
// system managers.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { FileCleanup } from "./FileCleanup";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const none = { files: 0, bytes: 0 };
const STATUS = {
  available: true,
  dryRun: true,
  trashed: { files: 2, bytes: 3 * 1024 * 1024 },
  deleted: { files: 1, bytes: 2048 },
  restored: none,
  waiting: { files: 3, bytes: 4 * 1024 * 1024 },
};

function server(status: unknown, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/files/cleanup": [200, status],
    ...extra,
  });
}

describe("Clean up removed files", () => {
  it("is a System settings tab showing what is waiting and its size", async () => {
    server(STATUS);
    renderAt("/settings/removed-files");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Removed files" }).getAttribute("href")).toBe(
      "/settings/removed-files",
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "Clean up removed files" }),
    ).toBeTruthy();
    expect(await screen.findByText("2 files (3.0 MB)")).toBeTruthy();
    expect(screen.getByText("1 file (2 KB)")).toBeTruthy();
    expect(screen.getByText("3 files (4.0 MB)")).toBeTruthy();
  });

  it("makes a folder marked as shared its own again (S-3374)", async () => {
    const user = userEvent.setup();
    let ours = false;
    let recent = true;
    const sent = server(STATUS, {
      "GET /api/system/files/cleanup": () => [
        200,
        ours ? STATUS : { available: false, problem: "lease_mismatch" },
      ],
      "POST /api/system/files/adopt": () => {
        if (recent) return [409, { error: "epoch_moving" }];
        ours = true;
        return [200, { adopted: true }];
      },
    });
    renderAt("/settings/removed-files");
    const button = await screen.findByRole("button", { name: "No other Oculus uses this folder" });
    await user.click(button);
    expect(await screen.findByText(/used in the last three hours/)).toBeTruthy();
    recent = false;
    await user.click(button);
    expect(await screen.findByText(/this Oculus's own again/)).toBeTruthy();
    expect(await screen.findByText("2 files (3.0 MB)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "No other Oculus uses this folder" })).toBeNull();
    expect(sent.filter((s) => s.path === "/api/system/files/adopt")).toHaveLength(2);
  });

  it("runs a step, asking for the password and a code again first", async () => {
    const user = userEvent.setup();
    let runs = 0;
    const sent = server(STATUS, {
      "POST /api/system/files/cleanup": () => {
        runs++;
        return runs === 1
          ? [403, { error: "reauthentication_required" }]
          : [200, { ...STATUS, dryRun: false, deleted: none }];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/removed-files");
    await user.click(await screen.findByRole("button", { name: "Run a clean-up step" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.getByText(/To clean up removed files, enter your password/)).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(runs).toBe(2);
    });
    expect(await screen.findByText(/Done\. Moved to the trash: 2 files/)).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST" && s.path === "/api/system/files/cleanup");
    expect(posts.map((p) => p.body)).toEqual([{}, {}]);
  });

  it("where nobody has an account on this computer, asks only for a yes (S-3790)", async () => {
    const user = userEvent.setup();
    let runs = 0;
    const sent = server(STATUS, {
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true, noPassword: true }],
      "POST /api/system/files/cleanup": () => {
        runs += 1;
        return runs === 1
          ? [403, { error: "reauthentication_required" }]
          : [200, { ...STATUS, dryRun: false, deleted: none }];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/removed-files");
    await user.click(await screen.findByRole("button", { name: "Run a clean-up step" }));
    expect(await screen.findByText(/there's no password to enter/)).toBeTruthy();
    expect(screen.queryByLabelText("Your password")).toBeNull();
    expect(screen.queryByLabelText(/Code from your app/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(runs).toBe(2);
    });
    expect(sent.find((s) => s.path === "/api/reauthenticate")?.body).toEqual({ with: "yes" });
  });

  it("says why nothing can be cleaned up when the folder isn't this database's", async () => {
    server({ available: false, problem: "lease_mismatch" });
    renderAt("/settings/removed-files");
    expect(await screen.findByText(/Another database is using the files folder/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run a clean-up step" })).toBeNull();
  });

  it("shows what is stuck in the trash, and says when the disk can't be cleaned up", async () => {
    server({ ...STATUS, stuck: { files: 1, bytes: 5 * 1024 * 1024 } });
    renderAt("/settings/removed-files");
    expect(await screen.findByText(/Stuck in the trash/)).toBeTruthy();
    expect(screen.getByText("1 file (5.0 MB)")).toBeTruthy();
    cleanup();
    server({ available: false, problem: "mtime_unreliable" });
    renderAt("/settings/removed-files");
    expect(await screen.findByText(/doesn't keep file times exactly enough/)).toBeTruthy();
  });

  it("after a database change says to adopt on the server, and offers no shortcut", async () => {
    server({ available: false, problem: "identity_changed" });
    renderAt("/settings/removed-files");
    expect(await screen.findByText(/runs npm run files:adopt/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run a clean-up step" })).toBeNull();
  });

  it("has nothing to run when nothing is waiting", async () => {
    server({ ...STATUS, trashed: none, deleted: none });
    renderAt("/settings/removed-files");
    expect(await screen.findByText("Nothing can be cleaned up right now.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Run a clean-up step" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("answers a refusal for someone who isn't a system manager", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/system/files/cleanup": [403, { error: "not_permitted" }],
    });
    renderAt("/settings/removed-files");
    expect(
      await screen.findByText("Only system managers can clean up removed files."),
    ).toBeTruthy();
  });

  it("says there is nothing in the admin's language, not always in English (S-1739)", async () => {
    server({ ...STATUS, trashed: none });
    await loadAdminCatalog("es");
    applyAdminLanguage("es");
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <FileCleanup />
        </QueryClientProvider>,
      );
      expect((await screen.findAllByText(/\(nada\)/)).length).toBeGreaterThan(0);
      expect(screen.queryByText(/nothing/)).toBeNull();
    } finally {
      applyAdminLanguage("en");
    }
  });
});
