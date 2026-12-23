// @vitest-environment jsdom
// Import from Omeka S (T-099c): a tab of System settings; the folder not set
// up; reading with the key sent once in the body and cleared; the mapping,
// a dry run, and the import after a confirmation; the last report; and a
// refusal for people who aren't system managers; an offline export uploaded
// instead of a read (S-525). Invented data only.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const SNAPSHOT = {
  source: "https://omeka.invalid/omeka",
  startedAt: "2026-12-14T10:00:00.000Z",
  finishedAt: "2026-12-14T10:01:00.000Z",
  counts: { items: 3, item_sets: 2, media: 4 },
  files: 1,
  problemCount: 0,
};

const READY = {
  configured: true,
  snapshot: SNAPSHOT,
  mappingSaved: false,
  reportKept: true,
  job: null,
};

const MAPPING = {
  format: "oculus-omeka-mapping",
  version: 1,
  templateKey: "item",
  properties: {
    "dcterms:title": { to: "title" },
    "dcterms:rights": { to: "rights" },
    "dcterms:description": { to: "field", field: "description" },
  },
};

function server(status: unknown, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/omeka-import": [200, status],
    "GET /api/omeka-import/mapping": [200, MAPPING],
    "GET /api/omeka-import/report": [
      200,
      {
        format: "oculus-omeka-import-report",
        result: { created: 6, updated: 0, unchanged: 0, filesAttached: 1, published: 2 },
      },
    ],
    ...extra,
  });
}

describe("Import from Omeka S", () => {
  it("is a System settings tab, and says how to set it up when the folder isn't", async () => {
    server({
      configured: false,
      snapshot: null,
      mappingSaved: false,
      reportKept: false,
      job: null,
    });
    renderAt("/settings/omeka-import");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(
      within(tabs).getByRole("tab", { name: "Import from Omeka S" }).getAttribute("href"),
    ).toBe("/settings/omeka-import");
    expect(await screen.findByText(/sets OCULUS_OMEKA_DIR/)).toBeTruthy();
  });

  it("reads with the key in the body once, then clears it", async () => {
    const user = userEvent.setup();
    const sent = server(
      { configured: true, snapshot: null, mappingSaved: false, reportKept: false, job: null },
      { "POST /api/omeka-import/read": [202, READY] },
    );
    renderAt("/settings/omeka-import");
    await user.type(
      await screen.findByLabelText("The Omeka S site's address"),
      "https://omeka.invalid",
    );
    await user.type(screen.getByLabelText("API key identity"), "inventedIdentity");
    await user.type(screen.getByLabelText("API key credential"), "inventedCredential");
    await user.click(screen.getByRole("button", { name: "Read the Omeka site" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/omeka-import/read")).toBe(true);
    });
    const read = sent.find((s) => s.path === "/api/omeka-import/read");
    expect(read?.body).toEqual({
      address: "https://omeka.invalid",
      keyIdentity: "inventedIdentity",
      keyCredential: "inventedCredential",
    });
    expect(read?.path).not.toContain("inventedCredential");
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>("API key credential").value).toBe("");
    });
  });

  it("shows the mapping, a dry run, the import after a confirmation, and the last report", async () => {
    const user = userEvent.setup();
    const sent = server(READY, {
      "POST /api/omeka-import/dry-run": [
        200,
        {
          templateKey: "item",
          snapshotFinished: true,
          unreadable: {},
          report: {
            counts: { items: 3, itemSets: 2, assets: 1, published: 2, drafts: 4 },
            unmappedProperties: [{ term: "bibo:numPages", values: 1 }],
            cannotPublishCount: 1,
            rightsNotes: 1,
            lostFileCount: 0,
          },
        },
      ],
      "POST /api/omeka-import/run": [202, READY],
    });
    renderAt("/settings/omeka-import");
    expect(await screen.findByText("the field description")).toBeTruthy();
    expect(screen.getByText("dcterms:rights")).toBeTruthy();
    expect(await screen.findByText(/6 made, 0 updated/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Do a dry run" }));
    expect(await screen.findByText(/3 records from items, 2 collections/)).toBeTruthy();
    expect(screen.getByText(/bibo:numPages/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Import into this site" }));
    expect(sent.some((s) => s.path === "/api/omeka-import/run")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Import now" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path === "/api/omeka-import/run")).toBe(
        true,
      );
    });
  });

  it("shows a running import's progress and stops it", async () => {
    const user = userEvent.setup();
    const sent = server(
      {
        ...READY,
        job: { kind: "import", state: "running", stopping: false, done: 2, total: 6, code: null },
      },
      { "POST /api/omeka-import/stop": [200, READY] },
    );
    renderAt("/settings/omeka-import");
    expect(await screen.findByText(/Importing: 2 of 6/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === "/api/omeka-import/stop")).toBe(true);
    });
  });

  it("answers a refusal for someone who isn't a system manager", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/omeka-import": [403, { error: "not_permitted" }],
    });
    renderAt("/settings/omeka-import");
    expect(await screen.findByText("Only system managers can import from Omeka S.")).toBeTruthy();
  });
});

describe("Uploading an offline export (S-525)", () => {
  const NONE = {
    configured: true,
    snapshot: null,
    mappingSaved: false,
    reportKept: false,
    job: null,
  };
  /** XMLHttpRequest that answers every upload the same way, and lists them. */
  function uploads(status: number, reply: unknown) {
    const sent: { path: string; name: string }[] = [];
    class FakeXhr {
      status = 0;
      responseText = "";
      onload: (() => void) | null = null;
      upload: { onprogress: ((e: unknown) => void) | null } = { onprogress: null };
      private path = "";
      open(_method: string, path: string) {
        this.path = path;
      }
      setRequestHeader() {
        // The headers are api.ts's own, tested there.
      }
      send(file: File) {
        sent.push({ path: this.path, name: file.name });
        this.upload.onprogress?.({ loaded: 1, total: 2, lengthComputable: true });
        setTimeout(() => {
          this.status = status;
          this.responseText = JSON.stringify(reply);
          this.onload?.();
        }, 0);
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    return sent;
  }
  const zip = new File(["zip"], "export.zip", { type: "application/zip" });
  async function choose(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole("heading", { name: "Or upload an offline export" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await user.upload(input, zip);
    expect(await screen.findByText("Chosen: export.zip")).toBeTruthy();
  }
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Upload the export" });

  it("sends the ZIP and shows the server taking it in", async () => {
    const user = userEvent.setup();
    let status: unknown = NONE;
    server(undefined, { "GET /api/omeka-import": () => [200, status] });
    const sent = uploads(202, {});
    renderAt("/settings/omeka-import");
    await screen.findByRole("heading", { name: "Or upload an offline export" });
    expect(button().disabled).toBe(true);
    await choose(user);
    status = {
      ...NONE,
      job: { kind: "upload", state: "running", stopping: false, done: 3, total: 9, code: null },
    };
    await user.click(button());
    expect(await screen.findByText(/Taking in the offline export: 3 of 9/)).toBeTruthy();
    expect(sent).toEqual([{ path: "/api/omeka-import/upload", name: "export.zip" }]);
    expect(screen.getByRole("progressbar", { name: "Taking in the offline export" })).toBeTruthy();
  });

  it("asks before taking the place of what was read", async () => {
    const user = userEvent.setup();
    server(READY);
    const sent = uploads(202, {});
    renderAt("/settings/omeka-import");
    await choose(user);
    expect(button().disabled).toBe(true);
    await user.click(
      screen.getByRole("checkbox", { name: "Use it in place of what was read before" }),
    );
    await user.click(button());
    await waitFor(() => {
      expect(sent.map((s) => s.path)).toEqual(["/api/omeka-import/upload?replace=1"]);
    });
  });

  it("says in plain words why an export wasn't taken", async () => {
    const user = userEvent.setup();
    server(NONE);
    uploads(507, { error: "disk_full" });
    renderAt("/settings/omeka-import");
    await choose(user);
    await user.click(button());
    expect(await screen.findByText(/hasn't enough free disk space/)).toBeTruthy();
    cleanup();
    for (const [code, words] of [
      ["unsafe_zip", /lead out of its folder, so none of it was used/],
      ["incomplete_snapshot", /missing from the ZIP file/],
      ["something_new", /didn't arrive whole/],
    ] as const) {
      server({
        ...NONE,
        job: { kind: "upload", state: "failed", stopping: false, done: 0, total: 0, code },
      });
      renderAt("/settings/omeka-import");
      expect(await screen.findByText(words)).toBeTruthy();
      cleanup();
    }
  });
});
