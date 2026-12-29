// @vitest-environment jsdom
// The record editor's Text tab (S-624): shown on a digital asset with page
// images or PDFs (and on another record when volunteer transcription has
// something for the person), never otherwise; each page file with its state
// in words; the open file in the address; the Files tab's "Text of <file>"
// opening the Text tab at that file; and "Read the text of every file here".
// Every name here is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply, type Sent } from "../testing.fixtures";
import {
  A1,
  CATALOGER,
  READER,
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "./records.fixtures";
import { forgetLists } from "./listMemory";
import { recordTabs, tabOfHash } from "./RecordEditor";
import { textState } from "./TextTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const PAGE_ID = "00000000-0000-4000-8000-00000000a001";
const PDF_ID = "00000000-0000-4000-8000-00000000a002";
const MP3_ID = "00000000-0000-4000-8000-00000000a003";
const file = (id: string, name: string, mediaType: string) => ({
  id,
  name,
  size: 2048,
  mediaType,
  createdAt: "2026-12-01T10:00:00.000Z",
  scan: "clean",
});
const FILES = {
  files: [
    file(PAGE_ID, "invented-letter.jpg", "image/jpeg"),
    file(PDF_ID, "invented-ledger.pdf", "application/pdf"),
    file(MP3_ID, "invented-song.mp3", "audio/mpeg"),
  ],
  maxFileBytes: null,
};
const STATES = {
  files: [
    { fileId: PAGE_ID, pages: 1, checked: 0, reading: null },
    {
      fileId: PDF_ID,
      pages: 0,
      checked: 0,
      reading: { requestedAt: "2026-12-01T10:00:00Z", languages: null, attempts: 0, problem: null },
    },
  ],
};

function server(
  kind: string,
  routes: Record<string, Reply | ((sent: Sent) => Reply)> = {},
  can = CATALOGER,
) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/records?limit=25": [200, { records: [], next: null }],
    [`GET ${API}`]: [200, recordReply({ can, record: { kind } })],
    [`GET ${API}/versions?limit=100`]: [200, VERSIONS_REPLY],
    [`GET ${API}/shares`]: [200, { shares: [] }],
    [`GET ${API}/files`]: [200, FILES],
    [`GET ${API}/text`]: [200, STATES],
    [`GET ${API}/files/${PAGE_ID}/text`]: [
      200,
      {
        pages: [
          {
            fileId: PAGE_ID,
            page: 1,
            source: "machine",
            languages: "eng",
            engine: "tesseract 5.3.0",
            confidence: 88,
            public: false,
            version: 1,
            length: 20,
            savedBy: "system:ocr",
            savedAt: "2026-12-01T10:00:00.000Z",
          },
        ],
        reading: null,
      },
    ],
    [`GET ${API}/files/${PAGE_ID}/text/1`]: [
      200,
      {
        page: {
          fileId: PAGE_ID,
          page: 1,
          source: "machine",
          languages: "eng",
          engine: "tesseract 5.3.0",
          confidence: 88,
          public: false,
          version: 1,
          length: 20,
          savedBy: "system:ocr",
          savedAt: "2026-12-01T10:00:00.000Z",
          text: "Dear invented cousin",
        },
      },
    ],
    ...routes,
  });
}

async function opened() {
  return screen.findByRole("heading", { level: 1, name: "An invented lantern" });
}

describe("which records have the Text tab (S-624)", () => {
  it("comes right after Files on a digital asset with pages, and on transcription's records", () => {
    expect(recordTabs("digital_asset", { deed: false, stage: false, pages: true })).toEqual([
      "details",
      "files",
      "text",
      "care",
      "access",
      "workflow",
      "history",
    ]);
    expect(recordTabs("digital_asset", { deed: false, stage: false })).not.toContain("text");
    expect(recordTabs("object", { deed: false, stage: false, transcription: true })).toEqual([
      "details",
      "files",
      "text",
      "care",
      "access",
      "workflow",
      "history",
    ]);
    expect(recordTabs("object", { deed: false, stage: false })).not.toContain("text");
    // A kind that keeps no files has no Files tab now transcription moved out.
    expect(recordTabs("agent", { deed: false, stage: false })).toEqual([
      "details",
      "access",
      "history",
    ]);
    expect(tabOfHash("#transcription-title")).toBe("text");
  });

  it("says each file's state", () => {
    const reading = { requestedAt: "x", languages: null, attempts: 0 };
    expect(textState(undefined)).toBe("not_read");
    expect(textState({ fileId: "f", pages: 0, checked: 0, reading: null })).toBe("not_read");
    expect(
      textState({ fileId: "f", pages: 0, checked: 0, reading: { ...reading, problem: null } }),
    ).toBe("waiting");
    expect(
      textState({ fileId: "f", pages: 2, checked: 0, reading: { ...reading, problem: "failed" } }),
    ).toBe("problem");
    expect(textState({ fileId: "f", pages: 2, checked: 1, reading: null })).toBe("machine");
    expect(textState({ fileId: "f", pages: 2, checked: 2, reading: null })).toBe("checked");
  });

  it("isn't there for a digital asset with no page images or PDFs", async () => {
    server("digital_asset", {
      [`GET ${API}/files`]: [
        200,
        { files: [file(MP3_ID, "invented-song.mp3", "audio/mpeg")], maxFileBytes: null },
      ],
    });
    renderAt(PATH);
    await opened();
    expect(await screen.findByRole("tab", { name: "Files" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Text" })).toBeNull();
  });
});

describe("the Text tab (S-624)", () => {
  it("lists the page files with their states and keeps the open file in the address", async () => {
    server("digital_asset");
    const view = renderAt(`${PATH}?tab=text`);
    await opened();
    const tab = await screen.findByRole("tab", { name: "Text" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    const list = await screen.findByRole("list", { name: "Files with pages" });
    await within(list).findByText("Waiting");
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "invented-letter.jpg Read by machine",
      "invented-ledger.pdf Waiting",
    ]);
    // A file's name opens its text beside its picture; the address keeps it.
    await userEvent.click(within(list).getByRole("link", { name: "invented-letter.jpg" }));
    expect(
      await screen.findByRole("heading", { name: "Text of invented-letter.jpg" }),
    ).toBeTruthy();
    expect(view.router.state.location.search).toBe(`?tab=text&file=${PAGE_ID}`);
    expect(
      within(list).getByRole("link", { name: "invented-letter.jpg" }).getAttribute("aria-current"),
    ).toBe("true");
    expect(await screen.findByDisplayValue("Dear invented cousin")).toBeTruthy();
    // Closing it takes the file out of the address.
    await userEvent.click(screen.getByRole("button", { name: "Close the text" }));
    expect(view.router.state.location.search).toBe("?tab=text");
    expect(screen.queryByRole("heading", { name: "Text of invented-letter.jpg" })).toBeNull();
    view.unmount();

    // A link with the file lands on its text.
    server("digital_asset");
    renderAt(`${PATH}?tab=text&file=${PAGE_ID}`);
    expect(
      await screen.findByRole("heading", { name: "Text of invented-letter.jpg" }),
    ).toBeTruthy();
  });

  it("asks before text that was typed goes with the file, the tab or the page (S-1696)", async () => {
    server("digital_asset");
    const { router } = renderAt(`${PATH}?tab=text&file=${PAGE_ID}`);
    await opened();
    const box = await screen.findByDisplayValue("Dear invented cousin");
    const send = () => screen.getByRole("button", { name: "Send for review" });
    expect(send().hasAttribute("disabled")).toBe(false);
    await userEvent.type(box, ", and all");
    // A status change draws the record again, so it waits for the text too.
    expect(send().hasAttribute("disabled")).toBe(true);
    const ways: (() => Promise<void>)[] = [
      () => userEvent.click(screen.getByRole("button", { name: "Close the text" })),
      () => userEvent.click(screen.getByRole("link", { name: "invented-ledger.pdf" })),
      () => userEvent.click(screen.getByRole("tab", { name: "Files" })),
      () => router.navigate(`/sites/${SITE_1}`),
    ];
    for (const go of ways) {
      await go();
      const asked = await screen.findByRole("region", { name: "Leave without saving?" });
      await userEvent.click(within(asked).getByRole("button", { name: "Stay on this record" }));
      expect(router.state.location.search).toBe(`?tab=text&file=${PAGE_ID}`);
      expect(screen.getByDisplayValue("Dear invented cousin, and all")).toBeTruthy();
    }
    await userEvent.click(screen.getByRole("button", { name: "Close the text" }));
    await userEvent.click(
      within(await screen.findByRole("region", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave and discard my changes" },
      ),
    );
    expect(router.state.location.search).toBe("?tab=text");
    // Nothing is left to ask about.
    await userEvent.click(screen.getByRole("tab", { name: "Files" }));
    expect(router.state.location.search).toBe("?tab=files");
  });

  it("says the states couldn't be read, never that every file is unread (S-1697)", async () => {
    server("digital_asset", { [`GET ${API}/text`]: [500, { error: "internal" }] });
    renderAt(`${PATH}?tab=text`);
    await opened();
    const list = await screen.findByRole("list", { name: "Files with pages" });
    expect(await screen.findByRole("alert", undefined, { timeout: 15_000 })).toBeTruthy();
    expect(within(list).queryByText("Not read")).toBeNull();
  }, 20_000);

  it("opens from the Files tab's link at that file", async () => {
    server("digital_asset");
    const view = renderAt(`${PATH}?tab=files`);
    await opened();
    await userEvent.click(
      await screen.findByRole("button", { name: "Text of invented-letter.jpg" }),
    );
    expect(view.router.state.location.search).toBe(`?tab=text&file=${PAGE_ID}`);
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");
    expect(
      await screen.findByRole("heading", { name: "Text of invented-letter.jpg" }),
    ).toBeTruthy();
  });

  it("asks the server to read every unread file, and says what it did", async () => {
    const sent = server("digital_asset", {
      [`POST ${API}/text/read`]: [202, { queued: 50, left: 3 }],
    });
    renderAt(`${PATH}?tab=text`);
    await opened();
    await userEvent.click(
      await screen.findByRole("button", { name: "Read the text of every file here" }),
    );
    expect(await screen.findByText(/50 files wait to be read by machine\. 3 more/)).toBeTruthy();
    const posted = sent.filter((s) => s.method === "POST" && s.path === `${API}/text/read`);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.body).toEqual({});
    // The states are read again after.
    expect(sent.filter((s) => s.method === "GET" && s.path === `${API}/text`).length).toBe(2);
  });

  it("offers no reading to someone who can't edit the record", async () => {
    server("digital_asset", {}, READER);
    renderAt(`${PATH}?tab=text`);
    await opened();
    expect(await screen.findByRole("list", { name: "Files with pages" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read the text of every file here" })).toBeNull();
  });

  it("holds volunteer transcription on another kind of record", async () => {
    server("object", {
      [`GET ${API}/transcription`]: [
        200,
        {
          recordId: RECORD_ID,
          open: false,
          siteId: SITE_1,
          pagesNeedingReview: 0,
          pagesDone: 0,
          columns: null,
          canChange: true,
        },
      ],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(await screen.findByRole("tab", { name: "Text" }));
    expect(await screen.findByRole("heading", { name: "Volunteer transcription" })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Files" }));
    // Not in the Files tab any more.
    expect(screen.queryByRole("heading", { name: "Volunteer transcription" })).toBeNull();
  });
});
