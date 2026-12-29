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
import { setPauseForTests } from "./addFile";
import { BatchUpload, planFor, type FileMatch } from "./BatchUpload";
import { A1, RECORD_ID, TEMPLATE } from "./records.fixtures";

const enc = new TextEncoder();
/** A tiny JPEG whose Photoshop APP13 block holds IPTC's title, caption, keyword and date. */
function jpegWithIptc(): Uint8Array<ArrayBuffer> {
  const rec = (dataset: number, text: string) => {
    const v = enc.encode(text);
    return [0x1c, 2, dataset, v.length >> 8, v.length & 0xff, ...v];
  };
  const iptc = [
    ...rec(5, "Loading strawberries"),
    ...rec(120, "Crates on an invented platform."),
    ...rec(25, "Strawberries"),
    ...rec(55, "19250614"),
  ];
  const block = [
    ...enc.encode("Photoshop 3.0\u0000"),
    ...enc.encode("8BIM"),
    0x04,
    0x04,
    0,
    0,
    0,
    0,
    iptc.length >> 8,
    iptc.length & 0xff,
    ...iptc,
    ...(iptc.length % 2 === 1 ? [0] : []),
  ];
  const len = block.length + 2;
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xed, len >> 8, len & 0xff, ...block, 0xff, 0xd9]);
}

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

const DC_TEMPLATES = {
  templates: [
    {
      key: "t-object",
      version: 1,
      template: {
        ...TEMPLATE,
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "long_text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
            standards: [{ standard: "dcterms", element: "description" }],
          },
          {
            key: "date",
            label: "Date",
            kind: "date",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
            standards: [{ standard: "dcterms", element: "date" }],
          },
          {
            key: "subject",
            label: "Subject",
            kind: "text",
            required: false,
            repeatable: true,
            visibility: "public",
            inherited: false,
            standards: [{ standard: "dcterms", element: "subject" }],
          },
        ],
      },
    },
    TEMPLATES.templates[1],
  ],
};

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
    // Left out before anything is made for it (S-1734): too large for the
    // server, or a file the computer keeps in every folder for itself.
    expect(planFor({ size: 5000 }, found({}), 4096)).toEqual({
      action: "skip",
      note: "It is larger than this server takes (4.0 KB).",
    });
    expect(planFor({ size: 4096 }, found({}), 4096).action).toBe("new");
    for (const fileName of [".DS_Store", "._DS5C74.tif", "Thumbs.db", "desktop.ini"]) {
      expect([fileName, planFor({ size: 1 }, found({ fileName })).action]).toEqual([
        fileName,
        "skip",
      ]);
    }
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
        [`POST /api/records/${RECORD_ID}/events`]: [201, {}],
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
    // The record that already existed gets one "digitized" event; the new
    // draft none, so it can still be deleted (T-159b2).
    const events = sent.filter((s) => s.path.endsWith("/events"));
    expect(events.map((s) => s.path)).toEqual([`/api/records/${RECORD_ID}/events`]);
    expect(events[0]?.body).toEqual({
      event: {
        type: "digitized",
        on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
        outcome: "Files added by a batch upload",
      },
    });
    await screen.findByText(/^Done\. New drafts/);
    expect(screen.queryByText(/Digitized" event couldn't be added/)).toBeNull();
  });

  it("starts a batch on the photograph form where there is one (S-3160)", async () => {
    const form = (key: string, label: string, kind: string) => ({
      key,
      version: 1,
      template: { key, label, appliesTo: [kind], fields: [] },
    });
    fakeServer(
      base({
        "GET /api/templates": [
          200,
          {
            templates: [
              form("document", "Letter", "object"),
              form("photograph", "Photograph", "object"),
              form("t-scan", "Scan", "digital_asset"),
            ],
          },
        ],
        "POST /api/batch-upload/matches": [
          200,
          { files: [{ fileName: "IMG_0001.jpg", title: "IMG 0001", candidates: [] }] },
        ],
      }),
    );
    show();
    await pick([file("IMG_0001.jpg")]);
    const template = await screen.findByRole("button", { name: /Template for new drafts/ });
    expect(template.textContent).toContain("Photograph");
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

  it("fills a new draft from the photo's own details, and tries again without them if refused (T-115)", async () => {
    let objects = 0;
    const sent: Sent[] = fakeServer(
      base({
        "GET /api/templates": [200, DC_TEMPLATES],
        "POST /api/batch-upload/matches": [
          200,
          { files: [{ fileName: "scan_0042.jpg", title: "scan 0042", candidates: [] }] },
        ],
        "POST /api/records": (request: Sent) => {
          const record = (request.body as { record: { kind: string } }).record;
          if (record.kind !== "object") return [201, { record: { id: SCAN }, version: 1 }];
          objects++;
          return objects === 1
            ? [422, { issues: [{ path: ["fields", "date"], code: "invalid_date", message: "x" }] }]
            : [201, { record: { id: NEW_ITEM }, version: 1 }];
        },
      }),
    );
    fakeXhr();
    show();
    await pick([new File([jpegWithIptc()], "scan_0042.jpg", { type: "image/jpeg" })]);
    expect(
      await screen.findByText(/From the file: title “Loading strawberries” · date 1925-06-14/),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /New draft: Loading strawberries/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add 1 files" }));
    expect(
      await screen.findByText(
        "Made a new draft and added the file. The file's own details didn't fit the template's fields, so they were left out.",
      ),
    ).toBeTruthy();
    const objectsSent = sent
      .filter((s) => s.method === "POST" && s.path === "/api/records")
      .map((s) => (s.body as { record: { kind: string } }).record)
      .filter((r) => r.kind === "object");
    expect(objectsSent).toEqual([
      {
        kind: "object",
        title: "Loading strawberries",
        templateKey: "t-object",
        fields: {
          description: "Crates on an invented platform.",
          date: "1925-06-14",
          subject: ["Strawberries"],
        },
      },
      { kind: "object", title: "Loading strawberries", templateKey: "t-object", fields: {} },
    ]);
  });

  it("says what a recording is, and when it must be converted before a browser can play it (T-141b)", async () => {
    fakeServer(
      base({
        "GET /api/templates": [200, DC_TEMPLATES],
        "POST /api/batch-upload/matches": [
          200,
          { files: [{ fileName: "reel_7.avi", title: "reel 7", candidates: [] }] },
        ],
      }),
    );
    show();
    // An invented AVI: only its RIFF header.
    const avi = new Uint8Array(64);
    avi.set([0x52, 0x49, 0x46, 0x46, 56, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]);
    await pick([new File([avi], "reel_7.avi", { type: "video/x-msvideo" })]);
    expect(await screen.findByText(/From the file: AVI video\./)).toBeTruthy();
    expect(
      screen.getByText(/A browser can't play this file as it is: convert it first/),
    ).toBeTruthy();
  });

  it("offers nothing to someone who may not make records", async () => {
    fakeServer(base({ "GET /api/working-site": [200, { createKinds: [], review: false }] }));
    show();
    expect(await screen.findByText(/doesn't include making records/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose files" })).toBeNull();
  });

  it("makes nothing for a file too large for the server, though it was asked for (S-1734)", async () => {
    const sent = fakeServer(
      base({
        "POST /api/batch-upload/matches": [
          200,
          {
            files: [{ fileName: "big.jpg", title: "big", candidates: [] }],
            maxFileBytes: 4096,
          },
        ],
      }),
    );
    const uploads = fakeXhr();
    show();
    await pick([file("big.jpg", 5000)]);
    const row = (await screen.findAllByRole("row")).at(-1);
    if (row === undefined) throw new Error("no row");
    await userEvent.click(within(row).getByRole("button"));
    await userEvent.click(await screen.findByRole("option", { name: "New draft: big" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 files" }));
    expect(await screen.findByText(/0 added, 1 failed/)).toBeTruthy();
    expect(screen.getByText("It is larger than this server takes (4.0 KB).")).toBeTruthy();
    expect(sent.filter((s) => s.path === "/api/records")).toEqual([]);
    expect(uploads).toEqual([]);
  });

  it("waits for the files chosen last to be read, not the ones before them (S-1734)", async () => {
    fakeServer(
      base({
        "POST /api/batch-upload/matches": (request: Sent) => [
          200,
          {
            files: (request.body as { fileNames: string[] }).fileNames.map((fileName) => ({
              fileName,
              title: fileName,
              candidates: [],
            })),
          },
        ],
      }),
    );
    show();
    /** A file whose bytes come only when let go. */
    const held = (name: string) => {
      let go: () => void = () => undefined;
      const wait = new Promise<void>((resolve) => {
        go = resolve;
      });
      const f = new File([jpegWithIptc()], name, { type: "image/jpeg" });
      const slice = f.slice.bind(f);
      f.slice = (...args: Parameters<File["slice"]>) => {
        const part = slice(...args);
        const read = part.arrayBuffer.bind(part);
        part.arrayBuffer = () => wait.then(read);
        return part;
      };
      return {
        f,
        go: () => {
          go();
        },
      };
    };
    const first = held("first.jpg");
    const second = held("second.jpg");
    await pick([first.f]);
    await screen.findByText("first.jpg", { selector: "th" });
    await pick([second.f]);
    await screen.findByText("second.jpg", { selector: "th" });
    first.go();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const add = screen.getByRole<HTMLButtonElement>("button", { name: "Add 1 files" });
    expect(add.disabled).toBe(true);
    second.go();
    expect(await screen.findByText(/title “Loading strawberries”/)).toBeTruthy();
    expect(add.disabled).toBe(false);
  });

  it("cuts a title in the file that is longer than a record's may be, and gives the server's words (S-1734)", async () => {
    const sent = fakeServer(
      base({
        "POST /api/batch-upload/matches": [
          200,
          { files: [{ fileName: "a.jpg", title: "t".repeat(1500), candidates: [] }] },
        ],
        "POST /api/records": [
          422,
          { issues: [{ path: ["fields"], code: "required", message: "Condition is needed." }] },
        ],
      }),
    );
    show();
    await pick([file("a.jpg")]);
    await userEvent.click(await screen.findByRole("button", { name: "Add 1 files" }));
    expect(await screen.findByText(/Condition is needed\./)).toBeTruthy();
    const post = sent.find((s) => s.path === "/api/records");
    expect((post?.body as { record: { title: string } }).record.title).toHaveLength(1000);
  });
});
