// @vitest-environment jsdom
// Files from Omeka S on an item's Files panel (T-121b, D-529): "From Omeka
// S" opens the panel; the key goes in the bodies only; items are found and
// one opened; media without an original can't be chosen; copying sends the
// chosen media for this item with the rights a note by default (a statement
// only when ticked) and shows each one's outcome. Every name is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me } from "../testing.fixtures";
import { ItemFiles } from "./ItemFiles";
import { A1, RECORD_ID, TEMPLATE } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ASSETS = {
  templates: [
    {
      key: "t-any",
      version: 1,
      template: { ...TEMPLATE, key: "t-any", appliesTo: ["object", "digital_asset"] },
    },
  ],
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ItemFiles
          siteId={SITE_1}
          recordId={RECORD_ID}
          templateKey="t-any"
          canAdd
          published={false}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("files from Omeka S (T-121b)", () => {
  it("finds an item, chooses its files and copies them as scans of this item", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [`GET /api/records/${RECORD_ID}/scans`]: [200, { scans: [] }],
      "POST /api/omeka-files/items": [
        200,
        { items: [{ id: 10, title: "Main Street, looking north", media: 2 }], more: false },
      ],
      "POST /api/omeka-files/media": [
        200,
        {
          item: { id: 10, title: "Main Street, looking north", rights: "Free Use" },
          media: [
            { id: 30, title: "Front", mediaType: "image/png", copyable: true, rights: "" },
            { id: 33, title: "A video", mediaType: null, copyable: false, rights: "" },
          ],
        },
      ],
      "POST /api/omeka-files/copy": [
        200,
        { copied: 1, results: [{ mediaId: 30, recordId: "r", fileId: "f", rights: "note" }] },
      ],
    });
    show();
    await user.click(await screen.findByRole("button", { name: "From Omeka S" }));
    await user.type(screen.getByLabelText("The Omeka S site's address"), "https://omeka.invalid");
    await user.type(screen.getByLabelText("API key identity"), "inventedIdentity");
    await user.type(screen.getByLabelText("API key credential"), "inventedCredential");
    await user.type(screen.getByLabelText("Search its items"), "Main");
    await user.click(screen.getByRole("button", { name: "Find items" }));
    await user.click(await screen.findByRole("button", { name: "Main Street, looking north" }));
    const files = await screen.findByRole("list", { name: "Its files" });
    const video = within(files).getByLabelText<HTMLInputElement>("A video");
    expect(video.disabled).toBe(true);
    expect(within(files).getByLabelText<HTMLInputElement>("Front").checked).toBe(true);
    expect(screen.getByText("Rights in Omeka: Free Use")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Copy 1 file" }));
    expect(await screen.findByText("Copied.")).toBeTruthy();
    const find = sent.find((s) => s.path === "/api/omeka-files/items");
    expect(find?.body).toEqual({
      address: "https://omeka.invalid",
      keyIdentity: "inventedIdentity",
      keyCredential: "inventedCredential",
      page: 1,
      search: "Main",
    });
    expect(sent.every((s) => !s.path.includes("inventedCredential"))).toBe(true);
    const copy = sent.find((s) => s.path === "/api/omeka-files/copy");
    expect(copy?.body).toMatchObject({
      itemId: 10,
      mediaIds: [30],
      recordId: RECORD_ID,
      templateKey: "t-any",
      rights: { mode: "note" },
    });
    await waitFor(() => {
      expect(
        sent.filter((s) => s.path === `/api/records/${RECORD_ID}/scans`).length,
      ).toBeGreaterThan(1);
    });
  });

  async function opened(copy: Parameters<typeof fakeServer>[0][string]) {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/templates": [200, ASSETS],
      [`GET /api/records/${RECORD_ID}/scans`]: [200, { scans: [] }],
      "POST /api/omeka-files/items": [
        200,
        { items: [{ id: 10, title: "Main Street", media: 2 }], more: true },
      ],
      "POST /api/omeka-files/media": [
        200,
        {
          item: { id: 10, title: "Main Street", rights: "" },
          media: [
            { id: 30, title: "Front", mediaType: "image/png", copyable: true, rights: "" },
            { id: 31, title: "Back", mediaType: "image/png", copyable: true, rights: "" },
          ],
        },
      ],
      "POST /api/omeka-files/copy": copy,
    });
    show();
    await user.click(await screen.findByRole("button", { name: "From Omeka S" }));
    await user.type(screen.getByLabelText("The Omeka S site's address"), "https://omeka.invalid");
    await user.type(screen.getByLabelText("Search its items"), "Main");
    await user.click(screen.getByRole("button", { name: "Find items" }));
    return { user, sent };
  }

  it("copies only what failed when pressed again, never a file twice (S-1737)", async () => {
    let tries = 0;
    const { user, sent } = await opened(() => {
      tries++;
      return tries === 1
        ? [
            200,
            {
              copied: 1,
              results: [
                { mediaId: 30, recordId: "r", fileId: "f" },
                { mediaId: 31, code: "unreachable" },
              ],
            },
          ]
        : [200, { copied: 1, results: [{ mediaId: 31, recordId: "s", fileId: "g" }] }];
    });
    await user.click(await screen.findByRole("button", { name: "Main Street" }));
    await user.click(await screen.findByRole("button", { name: "Copy 2 files" }));
    await user.click(await screen.findByRole("button", { name: "Copy 1 file" }));
    await waitFor(() => {
      expect(tries).toBe(2);
    });
    const asked = sent
      .filter((s) => s.path === "/api/omeka-files/copy")
      .map((s) => (s.body as { mediaIds: number[] }).mediaIds);
    expect(asked).toEqual([[30, 31], [31]]);
  });

  it("reads the item's scans again when the answer didn't come: some may have (S-1737)", async () => {
    const { user, sent } = await opened([504, { error: "timeout" }]);
    await user.click(await screen.findByRole("button", { name: "Main Street" }));
    const before = sent.filter((s) => s.path.endsWith("/scans")).length;
    await user.click(await screen.findByRole("button", { name: "Copy 2 files" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => {
      expect(sent.filter((s) => s.path.endsWith("/scans")).length).toBeGreaterThan(before);
    });
  });

  it("forgets one site's items when another's address is typed, and pages the words asked (S-1737)", async () => {
    const { user, sent } = await opened([200, { copied: 0, results: [] }]);
    await screen.findByRole("button", { name: "Main Street" });
    await user.type(screen.getByLabelText("Search its items"), " depot");
    await user.click(screen.getByRole("button", { name: "More" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.path === "/api/omeka-files/items").at(-1)?.body).toMatchObject({
        page: 2,
        search: "Main",
      });
    });
    await user.click(await screen.findByRole("button", { name: "Main Street" }));
    await screen.findByRole("button", { name: "Copy 2 files" });
    await user.type(screen.getByLabelText("The Omeka S site's address"), "/other");
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Main Street" })).toBeNull();
  });
});
