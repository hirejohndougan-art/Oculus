// @vitest-environment jsdom
// Deed scans (T-066b, D-130): an accession's scans listed with names as
// text only, uploaded one after another with no If-Match or site header,
// a file too large refused before it is sent, removing asked first, and the
// server's refusals said plainly; an item's "Deed of gift" panel shows the
// accession's deed status and scans, and nothing at all to someone the
// server refuses. Every name and byte is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { AccessionScans, DeedOfGiftPanel } from "./DeedScans";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACC = "00000000-0000-4000-8000-0000000000c1";
const RECORD = "00000000-0000-4000-8000-0000000000e1";
const LIST = `GET /api/accessions/${ACC}/files`;
const DEED = {
  id: "77777777-7777-4777-8777-777777777777",
  name: "<b>Signed deed</b>.pdf",
  size: 4096,
  mediaType: "application/pdf",
  createdAt: "2026-11-30T10:00:00.000Z",
  scan: "clean",
};
const PAGE = {
  id: "88888888-8888-4888-8888-888888888888",
  name: "page 2.jpg",
  size: 2048,
  mediaType: "image/jpeg",
  createdAt: "2026-11-30T10:01:00.000Z",
  scan: "infected",
};

function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

interface SentUpload {
  url: string;
  headers: Record<string, string>;
}

/** A stand-in for XMLHttpRequest answering each upload with `answer`. */
function fakeXhr(answer: (n: number) => [number, unknown]) {
  const sent: SentUpload[] = [];
  class FakeXhr {
    upload = { onprogress: null as null | ((e: unknown) => void) };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    private headers: Record<string, string> = {};
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send() {
      sent.push({ url: this.url, headers: this.headers });
      const [status, body] = answer(sent.length);
      setTimeout(() => {
        this.status = status;
        this.responseText = JSON.stringify(body);
        this.onload?.();
      }, 0);
    }
    abort() {
      setTimeout(() => this.onabort?.(), 0);
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

const file = (name: string, size: number) =>
  new File([new Uint8Array(size)], name, { type: "application/pdf" });

describe("an accession's scans", () => {
  it("lists them with names as text, and links only the files the server sends", async () => {
    fakeServer({ [LIST]: [200, { files: [DEED, PAGE], maxFileBytes: 10_000 }] });
    show(<AccessionScans accessionId={ACC} />);
    const table = await screen.findByRole("table", { name: "Scans kept with this accession" });
    // The name is text, never markup.
    expect(within(table).getByText("<b>Signed deed</b>.pdf")).toBeTruthy();
    expect(table.querySelector("b")).toBeNull();
    const download = within(table).getByRole("link", { name: /Download <b>Signed deed/ });
    expect(download.getAttribute("href")).toBe(`/api/accessions/${ACC}/files/${DEED.id}/content`);
    // A PDF isn't viewed inline; the infected image gets no link at all.
    expect(within(table).queryByRole("link", { name: /View <b>Signed/ })).toBeNull();
    expect(within(table).queryByRole("link", { name: /page 2/ })).toBeNull();
    expect(within(table).getByText("Quarantined: can't be downloaded")).toBeTruthy();
    expect(within(table).getByText("Infected (quarantined)")).toBeTruthy();
  });

  it("uploads several scans one after another, with no If-Match or site", async () => {
    let listed = 0;
    fakeServer({
      [LIST]: () => {
        listed++;
        return [200, { files: listed > 1 ? [DEED] : [], maxFileBytes: 10_000 }];
      },
    });
    const sent = fakeXhr(() => [201, { file: DEED, created: true }]);
    show(<AccessionScans accessionId={ACC} />);
    expect(await screen.findByText("No scans yet.")).toBeTruthy();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, [file("deed.pdf", 100), file("letter.pdf", 200)]);
    await waitFor(() => {
      expect(screen.getByText("2 added.")).toBeTruthy();
    });
    expect(sent.map((s) => s.url)).toEqual([
      `/api/accessions/${ACC}/files`,
      `/api/accessions/${ACC}/files`,
    ]);
    expect(sent[0]?.headers["x-oculus-file-name"]).toBe("deed.pdf");
    expect(sent[0]?.headers["if-match"]).toBeUndefined();
    expect(sent[0]?.headers["x-oculus-site"]).toBeUndefined();
    expect(
      await screen.findByRole("table", { name: "Scans kept with this accession" }),
    ).toBeTruthy();
  });

  it("refuses a file too large before sending it, and says what the server refused", async () => {
    fakeServer({ [LIST]: [200, { files: [], maxFileBytes: 150 }] });
    const sent = fakeXhr(() => [403, { error: "not_permitted" }]);
    show(<AccessionScans accessionId={ACC} />);
    await screen.findByText("No scans yet.");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, [file("huge.pdf", 500), file("small.pdf", 10)]);
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("huge.pdf: it is larger than this server takes");
    expect(notice.textContent).toContain(
      "small.pdf: You may look at this accession's scans but not change them.",
    );
    expect(sent).toHaveLength(1);
  });

  it("removes a scan only after asking", async () => {
    const calls = fakeServer({
      [LIST]: [200, { files: [DEED], maxFileBytes: 10_000 }],
      [`DELETE /api/accessions/${ACC}/files/${DEED.id}`]: [200, { removed: true }],
    });
    const user = userEvent.setup();
    show(<AccessionScans accessionId={ACC} />);
    await user.click(await screen.findByRole("button", { name: /Remove <b>Signed deed/ }));
    expect(await screen.findByText(/The deed status doesn.t change/)).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Remove the scan" }));
    expect(await screen.findByText(/Removed <b>Signed deed/)).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
  });
});

describe("an item's Deed of gift panel", () => {
  const PANEL = `GET /api/records/${RECORD}/deed-of-gift`;

  it("shows the accession's deed status and its scans", async () => {
    const calls = fakeServer({
      [PANEL]: [200, { accession: { id: ACC, deedStatus: "signed", files: [DEED] } }],
    });
    show(<DeedOfGiftPanel recordId={RECORD} siteId={SITE_1} />);
    expect(await screen.findByRole("heading", { name: "Deed of gift" })).toBeTruthy();
    expect(screen.getByText("Signed")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the accession" }).getAttribute("href")).toBe(
      `/intake/accessions/${ACC}`,
    );
    expect(screen.getByRole("table", { name: "Scans kept with the accession" })).toBeTruthy();
    // Read with the working site; nothing to remove here.
    expect(calls.find((c) => c.path.endsWith("/deed-of-gift"))?.headers["x-oculus-site"]).toBe(
      SITE_1,
    );
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("says so when no accession names the record, or no scan is kept", async () => {
    fakeServer({ [PANEL]: [200, { accession: null }] });
    show(<DeedOfGiftPanel recordId={RECORD} siteId={SITE_1} />);
    expect(await screen.findByText(/No accession names this record/)).toBeTruthy();
    cleanup();
    fakeServer({ [PANEL]: [200, { accession: { id: ACC, deedStatus: "missing", files: [] } }] });
    show(<DeedOfGiftPanel recordId={RECORD} siteId={SITE_1} />);
    expect(await screen.findByText("No scan of the deed is kept.")).toBeTruthy();
  });

  it("isn't shown at all to someone who doesn't work with donors", async () => {
    const calls = fakeServer({ [PANEL]: [403, { error: "not_permitted" }] });
    show(<DeedOfGiftPanel recordId={RECORD} siteId={SITE_1} />);
    await waitFor(() => {
      expect(calls.some((c) => c.path.endsWith("/deed-of-gift"))).toBe(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("heading", { name: "Deed of gift" })).toBeNull();
  });
});
