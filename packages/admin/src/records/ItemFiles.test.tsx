// @vitest-environment jsdom
// An item's files (D-224): listed from its scans, each a link with a
// thumbnail of its first image; "Add files" makes a scan record for each
// file (a digital asset representing the item, with a template that allows
// it) and uploads the file to it; nothing offered without a template that
// allows scans, or to someone who may not edit. Every name is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import { ItemFiles, scanMediaType } from "./ItemFiles";
import { A1, RECORD_ID, TEMPLATE } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SCANS = `GET /api/records/${RECORD_ID}/scans`;
const SCAN_ID = "77777777-7777-4777-8777-777777777777";
const NEW_ID = "88888888-8888-4888-8888-888888888888";
const IMAGE = {
  id: "99999999-9999-4999-8999-999999999999",
  name: "front.jpg",
  size: 2048,
  mediaType: "image/jpeg",
  createdAt: "2026-12-01T12:00:00.000Z",
  scan: "clean",
};
const ASSETS = {
  templates: [
    { key: "t-object", version: 1, template: TEMPLATE },
    {
      key: "t-any",
      version: 1,
      template: { ...TEMPLATE, key: "t-any", appliesTo: ["object", "digital_asset"] },
    },
  ],
};

interface SentUpload {
  url: string;
  headers: Record<string, string>;
}

function fakeXhr() {
  const sent: SentUpload[] = [];
  class FakeXhr {
    upload: { onprogress: ((e: object) => void) | null } = { onprogress: null };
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
      setTimeout(() => {
        this.status = 201;
        this.responseText = JSON.stringify({ file: IMAGE, created: true });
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

function show(over: { canAdd?: boolean; published?: boolean; templateKey?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ItemFiles
          siteId={SITE_1}
          recordId={RECORD_ID}
          templateKey={over.templateKey ?? "t-object"}
          canAdd={over.canAdd ?? true}
          published={over.published ?? false}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("an item's files (D-224)", () => {
  it("lists its scans as links, with a thumbnail of each one's first image", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: [
        200,
        {
          scans: [
            { id: SCAN_ID, title: "Front <b>view</b>", mediaType: "image/jpeg", state: "draft" },
          ],
        },
      ],
      [`GET /api/records/${SCAN_ID}/files`]: [200, { files: [IMAGE], maxFileBytes: 4096 }],
    });
    show();
    const link = await screen.findByRole("link", { name: "Front <b>view</b>" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${SCAN_ID}`);
    await waitFor(() => {
      expect(screen.getByText(/Draft · 1 file/)).toBeTruthy();
    });
    const thumb = document.querySelector("img");
    expect(thumb?.getAttribute("src")).toBe(
      `/api/records/${SCAN_ID}/files/${IMAGE.id}/thumbnail?size=small`,
    );
  });

  it("puts the scans in order with Up and Down, and saves the whole order (S-878)", async () => {
    const user = userEvent.setup();
    const B = "7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b";
    const C = "7c7c7c7c-7c7c-4c7c-8c7c-7c7c7c7c7c7c";
    const scan = (id: string, title: string) => ({ id, title, state: "draft" });
    let order = [scan(SCAN_ID, "Envelope"), scan(B, "Page one"), scan(C, "Page two")];
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: () => [200, { scans: order }],
      [`GET /api/records/${SCAN_ID}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`GET /api/records/${B}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`GET /api/records/${C}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`PUT /api/records/${RECORD_ID}/scan-order`]: (r) => {
        const ids = (r.body as { scans: string[] }).scans;
        order = ids.map((id) => order.find((x) => x.id === id) ?? scan(id, "?"));
        return [200, { order: ids, changed: true }];
      },
    });
    show();
    expect(await screen.findByText(/the first is the item's main picture/)).toBeTruthy();
    // The first can't go up, the last can't go down.
    expect(
      (await screen.findByRole("button", { name: "Move Envelope up" })).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Move Page two down" }).hasAttribute("disabled"),
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Move Page two up" }));
    await waitFor(() => {
      expect(sent.some((x) => x.method === "PUT")).toBe(true);
    });
    const put = sent.find((x) => x.method === "PUT");
    expect(put?.body).toEqual({ scans: [SCAN_ID, C, B] });
    expect(put?.headers["x-oculus-site"]).toBe(SITE_1);
    await waitFor(() => {
      expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
        "Envelope",
        "Page two",
        "Page one",
      ]);
    });
  });

  it("says why an order wasn't saved, and offers no ordering to someone who may not edit", async () => {
    const user = userEvent.setup();
    const B = "7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b";
    const two = [
      { id: SCAN_ID, title: "Envelope", state: "published" },
      { id: B, title: "Page one", state: "published" },
    ];
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: [200, { scans: two }],
      [`GET /api/records/${SCAN_ID}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`GET /api/records/${B}/files`]: [200, { files: [], maxFileBytes: 4096 }],
      [`PUT /api/records/${RECORD_ID}/scan-order`]: [403, { error: "not_permitted" }],
    });
    show({ published: true });
    await user.click(await screen.findByRole("button", { name: "Move Page one up" }));
    expect(await screen.findByText(/only people who may publish here can change it/)).toBeTruthy();
    cleanup();
    show({ canAdd: false });
    await screen.findByRole("link", { name: "Page one" });
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  });

  it("adds each file as a scan of the item, with a template that allows it, then uploads it", async () => {
    let listed = 0;
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: () => {
        listed++;
        return [
          200,
          {
            scans: listed > 1 ? [{ id: NEW_ID, title: "Ledger page.png", state: "draft" }] : [],
          },
        ];
      },
      "POST /api/records": [201, { record: { id: NEW_ID }, version: 1 }],
      [`GET /api/records/${NEW_ID}/files`]: [200, { files: [], maxFileBytes: 4096 }],
    });
    const uploads = fakeXhr();
    show();
    expect(await screen.findByText("No files yet.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Add files" })).toBeTruthy();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    expect(input.multiple).toBe(true);
    await userEvent.upload(
      input,
      new File([new Uint8Array(100)], "Ledger page.png", { type: "image/png" }),
    );
    await waitFor(() => {
      expect(screen.getByText("Added.")).toBeTruthy();
    });
    const created = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(created?.body).toEqual({
      record: {
        kind: "digital_asset",
        title: "Ledger page.png",
        // The item's own template doesn't allow digital assets: the first that does.
        templateKey: "t-any",
        fields: {},
        mediaType: "image/png",
        represents: RECORD_ID,
      },
    });
    expect(created?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.url).toBe(`/api/records/${NEW_ID}/files`);
    expect(uploads[0]?.headers).toMatchObject({ "if-match": '"v1"', "x-oculus-site": SITE_1 });
    expect(await screen.findByRole("link", { name: "Ledger page.png" })).toBeTruthy();
  });

  it("says the largest file and which recordings play, and refuses a larger file before making its record (S-3100)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      "GET /api/upload-limit": [200, { maxFileBytes: 2048 }],
      [SCANS]: [200, { scans: [], maxFileBytes: 2048 }],
    });
    const uploads = fakeXhr();
    show();
    expect(await screen.findByText(/Files up to 2\.0 KB each/)).toBeTruthy();
    expect(screen.getByText("Which video and sound files play?")).toBeTruthy();
    expect(screen.getByText(/MP4 with H\.264 video and AAC sound, or MP3/)).toBeTruthy();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, new File([new Uint8Array(4096)], "Long film.mp4"));
    expect(await screen.findByText(/larger than this server/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    expect(uploads).toHaveLength(0);
  });

  it("offers nothing to add without a template that allows scans, or to someone who may not edit", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, { templates: [ASSETS.templates[0]] }],
      [SCANS]: [200, { scans: [] }],
    });
    show();
    expect(await screen.findByText(/No template allows scans and recordings/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
    cleanup();

    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: [200, { scans: [] }],
    });
    show({ canAdd: false });
    expect(await screen.findByText("No files yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
  });

  it("says new files start as drafts on a published item", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: [200, { scans: [] }],
    });
    show({ published: true });
    expect(await screen.findByText(/New files start as drafts/)).toBeTruthy();
  });

  it("gives a new scan the browser's plain type, else a generic one", () => {
    expect(scanMediaType(new File([], "a.png", { type: "image/png" }))).toBe("image/png");
    expect(scanMediaType(new File([], "a.bin"))).toBe("application/octet-stream");
    expect(scanMediaType(new File([], "a.x", { type: "text/html; charset=utf-8" }))).toBe(
      "application/octet-stream",
    );
  });

  it("makes no scan record for a file the server won't take (S-1733)", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [SCANS]: [200, { scans: [], maxFileBytes: 1024 }],
    });
    const uploads = fakeXhr();
    show();
    await screen.findByText("No files yet.");
    await screen.findByRole("button", { name: "Add files" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await userEvent.upload(input, new File([new Uint8Array(2000)], "Big.tif"));
    expect(await screen.findByText("It is larger than this server takes (1.0 KB).")).toBeTruthy();
    expect(sent.filter((s) => s.method === "POST")).toEqual([]);
    expect(uploads).toEqual([]);
  });
});
