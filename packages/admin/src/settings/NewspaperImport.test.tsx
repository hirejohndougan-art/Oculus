// @vitest-environment jsdom
// Import newspaper batches (T-118b2): a tab of System settings; the folder not
// set up; the batches listed, one imported with its languages, the progress
// with a stop; and a refusal for people who may not. Invented data only.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  SITE_2,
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

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

function server(status: Reply, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/newspaper-import": status,
    ...extra,
  });
}

describe("Import newspaper batches", () => {
  it("is a System settings tab, and says how to set it up when the folder isn't", async () => {
    server([200, { configured: false, batches: [], job: null }]);
    renderAt("/settings/newspaper-import");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Newspaper batches" }).getAttribute("href")).toBe(
      "/settings/newspaper-import",
    );
    expect(await screen.findByText(/sets OCULUS_NEWSPAPER_DIR/)).toBeTruthy();
  });

  it("says when its folder is in the files folder, and when another server is importing (S-602)", async () => {
    server([200, { configured: false, folderProblem: "in_files", batches: [], job: null }]);
    renderAt("/settings/newspaper-import");
    expect(await screen.findByText(/a folder inside the files folder/)).toBeTruthy();
    cleanup();
    server(
      [200, { configured: true, batches: [{ name: "batch_one", reportKept: false }], job: null }],
      { "POST /api/newspaper-import/run": [409, { error: "running_elsewhere" }] },
    );
    renderAt("/settings/newspaper-import");
    await userEvent.click(
      await screen.findByRole("button", { name: "Import batch_one into Invented archive site" }),
    );
    expect(await screen.findByText(/running on another of this install's servers/)).toBeTruthy();
  });

  it("says when the web host's background job does it, and when the host kept stopping it (S-1468)", async () => {
    const job = {
      batch: "batch_one",
      state: "running",
      stopping: false,
      done: 2,
      total: 9,
      code: null,
      issuesFailed: 0,
      problems: 0,
      background: true,
    };
    const status = { configured: true, batches: [], job };
    server([200, status]);
    renderAt("/settings/newspaper-import");
    expect(await screen.findByText(/does this in the background, a few minutes/)).toBeTruthy();
    expect(screen.getByText(/2 of 9/)).toBeTruthy();
    cleanup();
    server([200, { ...status, job: { ...job, state: "failed", code: "cut_off" } }]);
    renderAt("/settings/newspaper-import");
    expect(await screen.findByText(/stopped this import each time/)).toBeTruthy();
  });

  it("imports a batch with its languages, and shows the progress with a stop", async () => {
    const user = userEvent.setup();
    const running = {
      configured: true,
      batches: [{ name: "batch_invented_ver01", reportKept: false }],
      job: {
        batch: "batch_invented_ver01",
        state: "running",
        stopping: false,
        startedAt: "2026-12-16T09:00:00.000Z",
        finishedAt: null,
        done: 1,
        total: 3,
        code: null,
      },
    };
    let started = false;
    const sent = server([200, { configured: true, batches: running.batches, job: null }], {
      "GET /api/newspaper-import": () =>
        started ? [200, running] : [200, { ...running, job: null }],
      "POST /api/newspaper-import/run": () => {
        started = true;
        return [202, running];
      },
      "POST /api/newspaper-import/stop": [200, running],
    });
    renderAt("/settings/newspaper-import");
    const languages = await screen.findByLabelText("The text's languages");
    await user.clear(languages);
    await user.type(languages, "eng+spa");
    await user.click(
      screen.getByRole("button", {
        name: "Import batch_invented_ver01 into Invented archive site",
      }),
    );
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/newspaper-import/run")).toBe(true);
    });
    expect(sent.find((s) => s.path === "/api/newspaper-import/run")?.body).toEqual({
      batch: "batch_invented_ver01",
      languages: "eng+spa",
    });
    // The person's one site is the one it comes into (S-879).
    expect(sent.find((s) => s.path === "/api/newspaper-import/run")?.headers["x-oculus-site"]).toBe(
      SITE_1,
    );
    expect(await screen.findByText("Importing batch_invented_ver01: 1 of 3 issues")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(sent.some((x) => x.path === "/api/newspaper-import/stop")).toBe(true);
    });
  });

  it("asks which site the newspapers come into, and sends it (S-879)", async () => {
    const user = userEvent.setup();
    const A2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
    const batches = [{ name: "batch_invented_ver02", reportKept: false }];
    const sent = server([200, { configured: true, batches, job: null }], {
      "GET /api/me": [200, { ...me([A1, A2]), systemAdmin: true }],
      "POST /api/newspaper-import/run": [202, { configured: true, batches, job: null }],
    });
    renderAt("/settings/newspaper-import");
    expect(await screen.findByText("Choose the site the newspapers come into first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Import batch_invented_ver02/ })).toBeNull();
    await user.selectOptions(screen.getByLabelText("Import into"), "Invented second site");
    await user.click(
      await screen.findByRole("button", {
        name: "Import batch_invented_ver02 into Invented second site",
      }),
    );
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/newspaper-import/run")).toBe(true);
    });
    expect(sent.find((s) => s.path === "/api/newspaper-import/run")?.headers["x-oculus-site"]).toBe(
      SITE_2,
    );
    // The list was read again for that site, whose reports it shows.
    expect(
      sent.some((s) => s.path === "/api/newspaper-import" && s.headers["x-oculus-site"] === SITE_2),
    ).toBe(true);
  });

  it("says who may import when the server refuses", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/newspaper-import");
    expect(
      await screen.findByText(
        "Only system managers and this site's managers can import newspaper batches.",
      ),
    ).toBeTruthy();
  });
});

describe("Newspaper batches, when something changes on the way", () => {
  const batches = [{ name: "batch_invented_ver03", reportKept: false }];

  it("drops an import waiting for the password when another site is chosen (S-1843)", async () => {
    const user = userEvent.setup();
    const A2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
    server([200, { configured: true, batches, job: null }], {
      "GET /api/me": [200, { ...me([A1, A2]), systemAdmin: true }],
      "POST /api/newspaper-import/run": [403, { error: "reauthentication_required" }],
    });
    renderAt("/settings/newspaper-import");
    await user.selectOptions(await screen.findByLabelText("Import into"), "Invented archive site");
    await user.click(await screen.findByRole("button", { name: /into Invented archive site/ }));
    expect(await screen.findByLabelText("Your password")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Import into"), "Invented second site");
    expect(await screen.findByRole("button", { name: /into Invented second site/ })).toBeTruthy();
    expect(screen.queryByLabelText("Your password")).toBeNull();
  });

  it("stays on the screen when one answer is missed (S-1845)", async () => {
    const user = userEvent.setup();
    const job = {
      batch: "batch_invented_ver03",
      state: "running",
      stopping: false,
      done: 1,
      total: 3,
      code: null,
      issuesFailed: 0,
      problems: 0,
    };
    let down = false;
    server([200, {}], {
      "GET /api/newspaper-import": () =>
        down ? [429, { error: "rate_limited" }] : [200, { configured: true, batches, job }],
      "POST /api/newspaper-import/stop": () => {
        down = true;
        return [200, {}];
      },
    });
    renderAt("/settings/newspaper-import");
    await user.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(screen.getByText(/1 of 3 issues/)).toBeTruthy();
  });
});
