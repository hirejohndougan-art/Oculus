// @vitest-environment jsdom
// Add many files at once (T-114, D-233): the files' names go to the server
// for a plan; each file's default follows what was found (onto the record
// holding its number, a new draft, or skipped with the reason); nothing is
// written until "Add" is pressed; then a new draft is made where needed
// (with the number from the name), a scan record for each file, and the
// upload; a 429 waits and tries again. Every name and record is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, type Sent } from "../testing.fixtures";
import { BatchUpload, planFor, setPauseForTests, type FileMatch } from "./BatchUpload";
import { A1, RECORD_ID, TEMPLATE } from "./records.fixtures";

const NEW_ITEM = "33333333-3333-4333-8333-333333333333";
const SCAN = "44444444-4444-4444-8444-444444444444";
const TEMPLATES = {
  templates: [
    { key: "t-object", version: 1, template: TEMPLATE },
    {
      key: "t-scan",
      version: 1,
      template: { ...TEMPLATE, key: "t-scan", label: "Scan", appliesTo: ["digital_asset"] },
    },
  ],
};
const LANTERN = {
  recordId: RECORD_ID,
  title: "An invented lantern",
  kind: "object",
  state: "published",
  version: 3,
};

function fakeXhr() {
  const sent: string[] = [];
  class FakeXhr {
    upload: { onprogress: ((e: object) => void) | null } = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {
      return undefined;
    }
    send() {
      sent.push(this.url);
      setTimeout(() => {
        this.status = 201;
        this.responseText = JSON.stringify({ created: true });
        this.onload?.();
      }, 0);
    }
    abort() {
      return undefined;
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

beforeEach(() => {
  setPauseForTests(() => Promise.resolve());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <BatchUpload siteId={SITE_1} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const base = (extra: Record<string, unknown> = {}) => ({
  "GET /api/me": [200, me([A1])] as [number, unknown],
  "GET /api/working-site": [200, { createKinds: ["object", "digital_asset"], review: false }] as [
    number,
    unknown,
  ],
  "GET /api/templates": [200, TEMPLATES] as [number, unknown],
  "GET /api/record-types": [200, { recordTypes: [] }] as [number, unknown],
  ...extra,
});

const file = (name: string, size = 10) =>
  new File([new Uint8Array(size)], name, { type: "image/jpeg" });

async function pick(files: File[]) {
  await screen.findByRole("button", { name: "Choose files" });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, files);
}

describe("planFor", () => {
  const found = (over: Partial<FileMatch>): FileMatch => ({
    fileName: "x.jpg",
    title: "x",
    candidates: [],
    ...over,
  });
  it("adds to an item holding the number, skips other kinds and ambiguous numbers", () => {
    expect(
      planFor({ size: 1 }, found({ match: { value: "DS5C740014", typeKey: "n", record: LANTERN } }))
        .action,
    ).toBe("attach");
    expect(
      planFor(
        { size: 1 },
        found({
          match: { value: "DS5C740014", typeKey: "n", record: { ...LANTERN, kind: "place" } },
        }),
      ).action,
    ).toBe("skip");
    const two = planFor({ size: 1 }, found({ ambiguous: { value: "BOX-07", records: 2 } }));
    expect(two).toEqual({
      action: "skip",
      note: "BOX-07 is held by 2 records here. Add it from the right record's page, or make a new draft.",
    });
    expect(planFor({ size: 0 }, found({})).action).toBe("skip");
    expect(planFor({ size: 1 }, found({})).action).toBe("new");
  });
});

describe("adding many files (T-114)", () => {
  it("plans from the names, writes nothing until asked, then adds each file", async () => {
    const sent: Sent[] = fakeServer(
      base({
        "POST /api/batch-upload/matches": [
          200,
          {
            files: [
              {
                fileName: "DS5C740014_back.jpg",
                title: "DS5C740014 back",
                candidates: [{ typeKey: "archive_number", value: "DS5C740014" }],
                match: { value: "DS5C740014", typeKey: "archive_number", record: LANTERN },
              },
              {
                fileName: "DS5C740099.jpg",
                title: "DS5C740099",
                candidates: [{ typeKey: "archive_number", value: "DS5C740099" }],
              },
              { fileName: "IMG_0001.jpg", title: "IMG 0001", candidates: [] },
            ],
          },
        ],
        "POST /api/records": (request: Sent) => {
          const record = (request.body as { record: { kind: string } }).record;
          return [201, { record: { id: record.kind === "object" ? NEW_ITEM : SCAN }, version: 1 }];
        },
      }),
    );
    const uploads = fakeXhr();
    show();
    await pick([file("DS5C740014_back.jpg"), file("DS5C740099.jpg"), file("IMG_0001.jpg")]);
    expect(
      await screen.findByText(/1 to add to records here, 2 new drafts, 0 skipped/),
    ).toBeTruthy();
    const matches = sent.find((s) => s.path === "/api/batch-upload/matches");
    expect(matches?.body).toEqual({
      fileNames: ["DS5C740014_back.jpg", "DS5C740099.jpg", "IMG_0001.jpg"],
    });
    expect(sent.filter((s) => s.method === "POST" && s.path === "/api/records")).toHaveLength(0);

    // Skip the third file.
    const rows = screen.getAllByRole("row");
    const third = rows.find((r) => within(r).queryByText("IMG_0001.jpg") !== null);
    if (third === undefined) throw new Error("no row");
    await userEvent.click(within(third).getByRole("button"));
    await userEvent.click(await screen.findByRole("option", { name: "Skip it" }));

    await userEvent.click(screen.getByRole("button", { name: "Add 2 files" }));
    await waitFor(() => {
      expect(screen.getByText(/2 added, 0 failed, of 3 files/)).toBeTruthy();
    });
    const creates = sent
      .filter((s) => s.method === "POST" && s.path === "/api/records")
      .map((s) => s.body);
    expect(creates).toEqual([
      {
        record: {
          kind: "digital_asset",
          title: "DS5C740014_back.jpg",
          templateKey: "t-scan",
          fields: {},
          mediaType: "image/jpeg",
          represents: RECORD_ID,
        },
      },
      {
        record: { kind: "object", title: "DS5C740099", templateKey: "t-object", fields: {} },
        identifiers: {
          current: [{ type: "archive_number", value: "DS5C740099", primary: true }],
          former: [],
        },
      },
      {
        record: {
          kind: "digital_asset",
          title: "DS5C740099.jpg",
          templateKey: "t-scan",
          fields: {},
          mediaType: "image/jpeg",
          represents: NEW_ITEM,
        },
      },
    ]);
    expect(uploads).toEqual([`/api/records/${SCAN}/files`, `/api/records/${SCAN}/files`]);
    expect(
      screen.getByText("Made a new draft numbered DS5C740099 and added the file."),
    ).toBeTruthy();
    expect(screen.getByText("Skipped")).toBeTruthy();
  });

  it("waits and tries again when the server says too many requests", async () => {
    let calls = 0;
    fakeServer(
      base({
        "POST /api/batch-upload/matches": [
          200,
          {
            files: [
              {
                fileName: "DS5C740014.jpg",
                title: "DS5C740014",
                candidates: [{ typeKey: "archive_number", value: "DS5C740014" }],
                match: { value: "DS5C740014", typeKey: "archive_number", record: LANTERN },
              },
            ],
          },
        ],
        "POST /api/records": () => {
          calls++;
          return calls === 1
            ? [429, { error: "rate_limited" }]
            : [201, { record: { id: SCAN }, version: 1 }];
        },
      }),
    );
    fakeXhr();
    show();
    await pick([file("DS5C740014.jpg")]);
    await userEvent.click(await screen.findByRole("button", { name: "Add 1 files" }));
    expect(await screen.findByText("Added to An invented lantern.")).toBeTruthy();
    expect(calls).toBe(2);
  });

  it("offers nothing to someone who may not make records", async () => {
    fakeServer(base({ "GET /api/working-site": [200, { createKinds: [], review: false }] }));
    show();
    expect(await screen.findByText(/doesn't include making records/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose files" })).toBeNull();
  });
});
