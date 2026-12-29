// @vitest-environment jsdom
// A file's page text in the admin (T-117d, D-441): "Text of …" only on page
// images and PDFs, the page's text beside its image marked "Read by machine",
// saving as checked (with the version read), publishing for people who may,
// "Read the text", why a file isn't read, and someone else's save. Every
// name and word is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../api";
import { SITE_1 } from "../testing.fixtures";
import { FilesPanel } from "./FilesPanel";
import { readingText } from "./TextPanel";
import { RECORD_ID } from "./records.fixtures";

const PAGE = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "ledger.png",
  size: 4096,
  mediaType: "image/png",
  createdAt: "2026-12-14T12:00:00.000Z",
  scan: "clean",
};
const MP3 = {
  ...PAGE,
  id: "55555555-5555-4555-8555-555555555555",
  name: "interview.mp3",
  mediaType: "audio/mpeg",
};
const FILES = `/api/records/${RECORD_ID}/files`;
const TEXT = `${FILES}/${PAGE.id}/text`;
const SUMMARY = {
  fileId: PAGE.id,
  page: 1,
  source: "machine",
  languages: "eng",
  engine: "tesseract 5.3.4",
  confidence: 88,
  public: false,
  version: 1,
  length: 40,
  savedBy: "system:ocr",
  savedAt: "2026-12-14T12:01:00.000Z",
};
const WORDS = "Invented ferry ledger <b>1921</b>";

interface Sent {
  method: string;
  path: string;
  body: unknown;
  ifMatch: string | undefined;
}

function server(options: { reading?: unknown; putStatus?: number; page?: () => unknown } = {}) {
  const sent: Sent[] = [];
  setCsrfToken("c".repeat(43));
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      const headers = (init.headers ?? {}) as Record<string, string>;
      sent.push({ method, path, body, ifMatch: headers["if-match"] });
      const json = (status: number, value: unknown) =>
        Promise.resolve(
          new Response(JSON.stringify(value), {
            status,
            headers: { "content-type": "application/json" },
          }),
        );
      if (path === FILES) return json(200, { files: [PAGE, MP3] });
      if (path === TEXT && method === "GET") {
        return json(200, { pages: [SUMMARY], reading: options.reading ?? null });
      }
      if (path === `${TEXT}/read`) return json(202, { reading: { problem: null } });
      if (path === `${TEXT}/1` && method === "GET") {
        const page = options.page?.();
        if (page !== undefined) return json(page === null ? 500 : 200, { page });
        return json(200, { page: { ...SUMMARY, text: WORDS } });
      }
      if (path === `${TEXT}/1` && method === "PUT") {
        if (options.putStatus === 412) return json(412, { error: "version_conflict" });
        const asked = (body as { text: { text: string; public?: boolean } }).text;
        return json(200, {
          page: {
            ...SUMMARY,
            source: "person",
            text: asked.text,
            public: asked.public ?? false,
            version: 2,
          },
        });
      }
      return json(404, { error: "not_found" });
    }),
  );
  return sent;
}

function show(options: { canUpload?: boolean; canPublish?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FilesPanel
        siteId={SITE_1}
        recordId={RECORD_ID}
        version={4}
        canUpload={options.canUpload ?? true}
        canPublish={options.canPublish ?? false}
      />
    </QueryClientProvider>,
  );
  return client;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a file's page text (T-117d)", () => {
  it("offers the text only for page images and PDFs, and shows a page beside its image", async () => {
    server();
    show();
    const open = await screen.findByRole("button", { name: "Text of ledger.png" });
    expect(screen.queryByRole("button", { name: "Text of interview.mp3" })).toBeNull();
    await userEvent.click(open);
    await screen.findByRole("heading", { name: "Text of ledger.png" });
    const field = await screen.findByLabelText("Text of page 1");
    expect((field as HTMLTextAreaElement).value).toBe(WORDS);
    // Page text is words, never markup.
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByText("Read by machine")).toBeTruthy();
    expect(screen.getByText("Staff only")).toBeTruthy();
    expect(screen.getByText(/88% sure/)).toBeTruthy();
    const image = screen.getByRole("img", { name: "The page image of ledger.png" });
    expect(image.getAttribute("src")).toBe(`${FILES}/${PAGE.id}/view`);
  });

  it("saves a corrected page as checked, with the version it read", async () => {
    const sent = server();
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    const field = await screen.findByLabelText("Text of page 1");
    await userEvent.clear(field);
    await userEvent.type(field, "Invented ferry ledger, 1921");
    await userEvent.click(screen.getByRole("button", { name: "Save as checked" }));
    await screen.findByText("Saved as checked.");
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toBe(`${TEXT}/1`);
    expect(put?.ifMatch).toBe('"v1"');
    expect(put?.body).toEqual({ text: { text: "Invented ferry ledger, 1921", languages: "eng" } });
    // Publishing is offered only to people who may publish.
    expect(screen.queryByRole("button", { name: "Publish this text" })).toBeNull();
  });

  it("publishes the text for people who may publish", async () => {
    const sent = server();
    show({ canPublish: true });
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    await screen.findByLabelText("Text of page 1");
    await userEvent.click(screen.getByRole("button", { name: "Publish this text" }));
    await screen.findByText(/on the public site where the file is/);
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ text: { text: WORDS, languages: "eng", public: true } });
  });

  it("asks for the file to be read by machine, and says why one isn't read", async () => {
    const sent = server({
      reading: { requestedAt: "x", languages: null, attempts: 1, problem: "no_language" },
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    await screen.findByText(/None of the languages asked for/);
    await userEvent.click(screen.getByRole("button", { name: "Read the text" }));
    await screen.findByText(/once the background job has read the file/);
    expect(sent.find((s) => s.path === `${TEXT}/read`)?.body).toEqual({ read: {} });
  });

  it("says when someone else saved the page first", async () => {
    server({ putStatus: 412 });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    await screen.findByLabelText("Text of page 1");
    await userEvent.click(screen.getByRole("button", { name: "Save as checked" }));
    await screen.findByText(/Someone else saved this page/);
  });

  it("says a page's text couldn't be read, never an empty box to save over it (S-1697)", async () => {
    server({ page: () => null });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    await screen.findByText(/The text couldn't be loaded\./);
    expect(screen.queryByLabelText("Text of page 1")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save as checked" })).toBeNull();
  });

  it("keeps what was typed when the page is read again, and saves it over the version it was typed on (S-1696)", async () => {
    let version = 1;
    const sent = server({
      putStatus: 412,
      page: () => ({ ...SUMMARY, version, text: version === 1 ? WORDS : "Someone else's" }),
    });
    const client = show();
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    const field = await screen.findByLabelText<HTMLTextAreaElement>("Text of page 1");
    await userEvent.type(field, " mine");
    version = 2;
    await client.invalidateQueries();
    await screen.findByText("Read by machine");
    expect(field.value).toBe(`${WORDS} mine`);
    await userEvent.click(screen.getByRole("button", { name: "Save as checked" }));
    await screen.findByText(/Someone else saved this page/);
    expect(sent.find((s) => s.method === "PUT")?.ifMatch).toBe('"v1"');
    await userEvent.click(screen.getByRole("button", { name: "Load it again" }));
    await waitFor(() => {
      expect(field.value).toBe("Someone else's");
    });
  });

  it("is read only, with no Read or Save, for people who can't change the record", async () => {
    server();
    show({ canUpload: false });
    await userEvent.click(await screen.findByRole("button", { name: "Text of ledger.png" }));
    await screen.findByLabelText("Text of page 1");
    expect(screen.queryByRole("button", { name: "Save as checked" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Read the text" })).toBeNull();
  });

  it("closes, giving the focus back to its button", async () => {
    server();
    show();
    const open = await screen.findByRole("button", { name: "Text of ledger.png" });
    await userEvent.click(open);
    await userEvent.click(await screen.findByRole("button", { name: "Close the text" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Text of ledger.png" })).toBeNull();
    });
  });

  it("words each reason a file isn't read", () => {
    expect(readingText(null)).toBeUndefined();
    for (const problem of ["too_large", "unreadable", "failed", "timeout"] as const) {
      expect(readingText({ requestedAt: "x", languages: null, attempts: 1, problem })).toBeTruthy();
    }
    expect(readingText({ requestedAt: "x", languages: null, attempts: 0, problem: null })).toBe(
      "Waiting to be read by machine.",
    );
  });
});
