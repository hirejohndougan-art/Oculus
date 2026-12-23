// @vitest-environment jsdom
// A file's preservation history in the admin (T-144b3, D-545): "History of
// …" on every file, its format and last check, its events newest first in
// words, a virus's name and a failure's finding shown as text, the PREMIS
// download, and the focus back on the button when it closes. Every name is
// invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../api";
import { SITE_1 } from "../testing.fixtures";
import { FilesPanel } from "./FilesPanel";
import { RECORD_ID } from "./records.fixtures";

const FILE = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "invented-letter.tif",
  size: 4096,
  mediaType: "image/tiff",
  createdAt: "2026-12-14T12:00:00.000Z",
  scan: "clean",
};
const FILES = `/api/records/${RECORD_ID}/files`;
const SHA = "ab".repeat(32);
const event = (over: Record<string, unknown>) => ({
  id: "x",
  type: "ingestion",
  at: "2026-12-01T10:00:00.000000Z",
  outcome: "success",
  agent: "system:fixity",
  agentName: null,
  code: null,
  location: null,
  signature: null,
  format: null,
  relatedSha256: null,
  note: null,
  ...over,
});
const HISTORY = {
  file: { sha256: SHA },
  format: {
    puid: "fmt/353",
    name: "Tagged Image File Format",
    version: null,
    risk: "acceptable",
    identifier: "oculus-signatures 1",
    identifiedAt: "2026-12-02T10:00:00.000000Z",
  },
  fixity: { outcome: "mismatch", checkedAt: "2026-12-10T10:00:00.000000Z", lastOkAt: null },
  events: [
    event({
      id: "f",
      type: "fixity check",
      outcome: "failure",
      code: "mismatch",
      location: "primary",
    }),
    event({
      id: "s",
      type: "virus check",
      outcome: "failure",
      agent: "system:scanner",
      signature: "<b>Invented-Test-Signature</b>",
    }),
    event({
      id: "fmt",
      type: "format identification",
      agent: "siegfried 1.11.1",
      format: {
        puid: "fmt/353",
        name: "Tagged Image File Format",
        version: "6",
        risk: "acceptable",
      },
    }),
    event({
      id: "a",
      agent: "user:11111111-1111-4111-8111-111111111111",
      agentName: "Bea Invented",
    }),
  ],
  more: false,
};

const TECHNICAL = {
  technical: {
    metadata: {
      image: { width: 6000, height: 4000, colorSpace: "RGB", bitsPerSample: 16, pages: 1 },
      document: { pages: 12, version: "1.4", encrypted: true },
      recording: {
        container: "MP4",
        durationSeconds: 75,
        audio: { codec: "AAC", sampleRate: 48000 },
        video: { codec: "H.264", width: 640, height: 480 },
      },
      embedded: { exif: { Artist: "<i>A. Invented</i>" }, iptc: { Keywords: ["one", "two"] } },
      unread: [{ part: "recording", why: "tool_failed" }],
    },
    readers: ["oculus-technical 1", "exiftool 12.76"],
    readAt: "2026-12-20T10:00:00.000000Z",
  },
};

function server(history: unknown = HISTORY, technical: unknown = { technical: null }) {
  setCsrfToken("c".repeat(43));
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => {
      const json = (status: number, value: unknown) =>
        Promise.resolve(
          new Response(JSON.stringify(value), {
            status,
            headers: { "content-type": "application/json" },
          }),
        );
      if (path === FILES) return json(200, { files: [FILE] });
      if (path === `${FILES}/${FILE.id}/history`) return json(200, history);
      if (path === `${FILES}/${FILE.id}/technical`) return json(200, technical);
      return json(404, { error: "not_found" });
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a file's preservation history (T-144b3)", () => {
  it("shows the format, the last check and every event in words, newest first", async () => {
    server();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    const open = await screen.findByRole("button", { name: "History of invented-letter.tif" });
    await userEvent.click(open);
    const heading = await screen.findByRole("heading", {
      name: "Preservation history of invented-letter.tif",
    });
    expect(document.activeElement).toBe(heading);
    expect(
      await screen.findByText(
        /Format: Tagged Image File Format \(PRONOM ID fmt\/353; acceptable\)/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/found that its stored copy has changed/)).toBeTruthy();
    expect(screen.getByText(SHA)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Events, newest first" });
    const rows = within(table).getAllByRole("row").slice(1);
    const row = (i: number): HTMLElement => {
      const found = rows[i];
      if (found === undefined) throw new Error(`no row ${String(i)}`);
      return found;
    };
    expect(rows.map((r) => within(r).getAllByRole("cell")[1]?.textContent)).toEqual([
      "Fixity check",
      "Virus scan",
      "Format identified",
      "Stored",
    ]);
    expect(within(row(0)).getByText("The stored copy had changed.")).toBeTruthy();
    // A virus's name is text, never markup.
    expect(within(row(1)).getByText("Virus found: <b>Invented-Test-Signature</b>.")).toBeTruthy();
    expect(document.querySelector("td b")).toBeNull();
    expect(within(row(2)).getByText("siegfried 1.11.1")).toBeTruthy();
    expect(within(row(3)).getByText("Bea Invented")).toBeTruthy();
    const download = screen.getByRole("link", { name: "Download as PREMIS XML" });
    expect(download.getAttribute("href")).toBe(`${FILES}/${FILE.id}/premis.xml`);
    await userEvent.click(screen.getByRole("button", { name: "Close the history" }));
    expect(screen.queryByRole("heading", { name: /Preservation history/ })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "History of invented-letter.tif" }),
      );
    });
  });

  it("offers the preservation copy made from an at-risk original (T-144b4)", async () => {
    server({
      ...HISTORY,
      fixity: null,
      preservationCopy: {
        sha256: "cd".repeat(32),
        size: 3 * 1024 * 1024,
        width: 2000,
        height: 1500,
        madeWith: "oculus-tiff 1",
        madeAt: "2026-12-12T10:00:00.000000Z",
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "History of invented-letter.tif" }),
    );
    expect(
      await screen.findByText(/Preservation copy: a baseline TIFF, 2,?000 × 1,?500 pixels/),
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: "Download the preservation copy" });
    expect(link.getAttribute("href")).toBe(`${FILES}/${FILE.id}/preservation-copy`);
  });

  it("says how its copy in the second storage location was last found (T-144b7)", async () => {
    server({
      ...HISTORY,
      secondFixity: {
        outcome: "ok",
        checkedAt: "2026-12-11T10:00:00.000000Z",
        lastOkAt: "2026-12-11T10:00:00.000000Z",
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "History of invented-letter.tif" }),
    );
    expect(
      await screen.findByText(
        /Its copy in the second storage location was last checked or made, and found unchanged/,
      ),
    ).toBeTruthy();
  });

  it("shows what the organization's Archivematica keeps of it (T-144b6)", async () => {
    server({
      ...HISTORY,
      archivematica: [
        {
          aipUuid: "8e7d6c5b-4a3f-4e2d-9c1b-0a9f8e7d6c5b",
          fileUuid: "00000000-0000-4000-8000-000000000001",
          dipUuid: "9f8e7d6c-5b4a-4f3e-8d2c-1b0a9f8e7d6c",
          linkedAt: "2026-12-15T12:00:00.000Z",
        },
      ],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "History of invented-letter.tif" }),
    );
    expect(
      await screen.findByText(
        /In the organization's Archivematica: AIP 8e7d6c5b-4a3f-4e2d-9c1b-0a9f8e7d6c5b, its file 00000000-0000-4000-8000-000000000001/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Access copy \(DIP\): 9f8e7d6c/)).toBeTruthy();
  });
});

describe("a file's technical details (S-591)", () => {
  const open = async (technical: unknown) => {
    server(HISTORY, technical);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole("button", { name: `History of ${FILE.name}` }));
    return screen.findByRole("region", { name: "Technical details" });
  };

  it("shows the facts in words, and what is written in the file as text", async () => {
    const panel = await open(TECHNICAL);
    expect(await within(panel).findByText("Size: 6,000 × 4,000 pixels")).toBeTruthy();
    expect(within(panel).getByText("Bits a colour: 16")).toBeTruthy();
    expect(within(panel).getByText("Pages: 12")).toBeTruthy();
    expect(within(panel).getByText("Length: 1 min 15 s")).toBeTruthy();
    expect(within(panel).getByText("Sample rate: 48,000 Hz")).toBeTruthy();
    // One image in the file is no news.
    expect(within(panel).queryByText(/Images in the file/)).toBeNull();
    expect(within(panel).getByText("EXIF Artist: <i>A. Invented</i>")).toBeTruthy();
    expect(within(panel).getByText("IPTC Keywords: one; two")).toBeTruthy();
    expect(
      within(panel).getByText("A program set up to read it failed on this file."),
    ).toBeTruthy();
    expect(within(panel).getByText(/by oculus-technical 1, exiftool 12\.76/)).toBeTruthy();
  });

  it("says when they haven't been read yet, and when there are none", async () => {
    expect(await within(await open({ technical: null })).findByText(/Not read yet/)).toBeTruthy();
    cleanup();
    const none = { ...TECHNICAL.technical, metadata: { unread: [] } };
    expect(
      await within(await open({ technical: none })).findByText(/no technical details/),
    ).toBeTruthy();
  });

  it("offers a document's PDF/A and a picture's access copy to download (S-592)", async () => {
    const made = { sha256: SHA, size: 2048, madeAt: "2026-12-20T10:00:00.000000Z" };
    server({
      ...HISTORY,
      preservationCopy: { ...made, width: null, height: null },
      accessCopy: { ...made, width: 2400, height: 1600 },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={1} canUpload={false} />
      </QueryClientProvider>,
    );
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: `History of ${FILE.name}` }));
    expect(await screen.findByText(/Preservation copy: a PDF\/A, 2(\.0)? KB/)).toBeTruthy();
    expect(screen.getByText(/Access copy: 2,400 × 1,600 pixels/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Download it" }).getAttribute("href")).toBe(
      `${FILES}/${FILE.id}/access-copy`,
    );
  });
});
