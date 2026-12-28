// @vitest-environment jsdom
// "Add a photo" (S-2750 to S-2770): from the archive, with its own caption
// and source; from the computer or another site's address, each asking where
// it came from; and nothing left behind when it is closed. Names are invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import { PicturePicker } from "../builder/blueprint/adapter/PicturePicker";
import { fakeServer, SITE_1, type Handler, type Reply } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Uploads go out by XMLHttpRequest: answered with `media`, each address kept. */
function uploads(answer: object): string[] {
  const asked: string[] = [];
  class FakeXhr {
    upload = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    open(_method: string, url: string) {
      asked.push(url);
    }
    setRequestHeader() {
      // Headers aren't looked at here.
    }
    send() {
      setTimeout(() => {
        this.status = 201;
        this.responseText = JSON.stringify(answer);
        this.onload?.();
      }, 0);
    }
    abort() {
      // Never aborted here.
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return asked;
}

const S = `/api/sites/${SITE_1}`;
const media = (id: string, citation: object, more: object = {}) => ({
  ...{ id, size: 10, mediaType: "image/png", width: 4, height: 3 },
  ...{ description: "Crates", version: 1, setAt: "2026-12-28T00:00:00.000Z", scan: "clean" },
  citation,
  ...more,
});
const SAID = {
  caption: "A family harvesting, 1909",
  source: "Source: Example Archives, Gift of Bay Example",
  entry: "A family harvesting, 1909. Example Archives, Gift of Bay Example.",
};

function open(routes: Record<string, Reply | Handler> = {}, how: { shownOnly?: boolean } = {}) {
  const done = vi.fn();
  const sent = fakeServer({
    [`GET ${S}/shown-records?*`]: [200, { records: [{ recordId: "r1", title: "A family" }] }],
    [`GET ${S}/shown-records/r1/source`]: [200, { source: SAID }],
    "GET /api/records/r1/files": [200, { files: [{ id: "f1", mediaType: "image/png" }] }],
    [`GET ${S}/media`]: [200, { media: [media("m1", {}), media("m2", { permission: "unsure" })] }],
    [`GET ${S}/pictures`]: [200, { folders: [], archive: [], uses: {} }],
    [`HEAD ${S}/shown-records/r1/picture`]: [200, {}],
    ...routes,
  });
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PicturePicker
        siteId={SITE_1}
        pictures={new Pictures(SITE_1, false, how.shownOnly === true)}
        title="Add a photo"
        onDone={done}
      />
    </QueryClientProvider>,
  );
  return { done, sent, view, dialog: screen.getByRole("dialog", { name: "Add a photo" }) };
}
/** The tab being looked at: the others keep what is filled in, out of reach. */
const shown = () =>
  within(document.querySelector<HTMLElement>("[role=tabpanel]:not([inert])") ?? document.body);
const press = (name: string) =>
  userEvent.click((name === "Close" ? screen : shown()).getByRole("button", { name }));
const tab = (name: string) => userEvent.click(screen.getByRole("tab", { name }));

const box = (name: string | RegExp) => shown().getByRole<HTMLInputElement>("textbox", { name });

describe("a photo from the archive (S-2750)", () => {
  it("brings its caption, source and entry, and lets the caption be changed", async () => {
    const { done, dialog } = open();
    await userEvent.type(box("Find it in your archive"), "family");
    await userEvent.click(await shown().findByRole("button", { name: "A family" }));
    await waitFor(() => {
      expect(box("Caption").value).toBe(SAID.caption);
    });
    expect(within(dialog).getAllByText(SAID.source, { exact: false }).length).toBe(2);
    await userEvent.clear(box("Caption"));
    await userEvent.type(box("Caption"), "Picking day");
    await press("Add to the page");
    await waitFor(() => {
      expect(done).toHaveBeenCalledWith({
        id: "record:r1",
        url: "/api/records/r1/files/f1/thumbnail?size=medium",
        alt: "A family",
        caption: "Picking day",
        source: SAID.source,
        entry: SAID.entry,
      });
    });
  });

  it("finds items visitors can't see yet only when asked, and says their source must wait", async () => {
    const { done } = open({
      [`GET ${S}/shown-records?*`]: [200, { records: [] }],
      "GET /api/records?*": [200, { records: [{ recordId: "r1", title: "A draft" }] }],
    });
    await userEvent.type(box("Find it in your archive"), "draft");
    expect(await shown().findByText(/Nothing with a picture was found/)).toBeTruthy();
    await userEvent.click(shown().getByRole("checkbox"));
    await userEvent.click(await shown().findByRole("button", { name: /A draft/ }));
    expect(shown().getByText(/Visitors can't see this item yet/)).toBeTruthy();
    await press("Add to the page");
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
    const [picked] = done.mock.calls[0] as [Record<string, unknown>];
    expect(picked).toMatchObject({ id: "record:r1", entry: "A draft" });
    expect(picked).not.toHaveProperty("source");
  });

  it("is all there is for someone who may edit only an exhibit", () => {
    open({}, { shownOnly: true });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(shown().queryByRole("checkbox")).toBeNull();
  });
});

describe("a photo from elsewhere (S-2760, S-2770)", () => {
  const saved = (sent: ReturnType<typeof open>["sent"], method: string) =>
    sent.filter((s) => s.method === method && s.path.startsWith(`${S}/media`));

  it("is fetched by its address, its questions filled in, and kept with the answers", async () => {
    const found = { title: "Crates of berries", holder: "Example State Library" };
    const { done, sent, view } = open({
      [`POST ${S}/media/from-address`]: [
        201,
        { media: media("m9", { ...found, permission: "unsure" }) },
      ],
      [`PUT ${S}/media/m9/citation`]: (request) => [
        200,
        { media: media("m9", (request.body as { citation: object }).citation, { version: 2 }) },
      ],
    });
    await tab("By URL");
    await userEvent.type(box(/URL \(web address\)/), "https://photos.example.org/a.png");
    await press("Get it");
    expect(
      (await shown().findByRole<HTMLInputElement>("textbox", { name: "Who holds it" })).value,
    ).toBe("Example State Library");
    expect(shown().getByText("Source: Example State Library")).toBeTruthy();
    expect(shown().getByText(/It stays off the live page/)).toBeTruthy();
    await userEvent.type(box(/What the picture shows/), "Wooden crates");
    await userEvent.type(box("Date"), "1910");
    await userEvent.selectOptions(shown().getByLabelText("May we show it?"), "out_of_copyright");
    expect(shown().getByText("It can go on the live page.")).toBeTruthy();
    await press("Add to the page");
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
    expect(saved(sent, "PUT")[0]).toMatchObject({
      body: {
        description: "Wooden crates",
        citation: { ...found, date: "1910", permission: "out_of_copyright" },
      },
    });
    const [picked] = done.mock.calls[0] as [Record<string, unknown>];
    expect(picked).toMatchObject({
      id: "media:m9",
      caption: "Crates of berries",
      cited: { line: "Source: Example State Library" },
    });
    expect(picked).not.toHaveProperty("held");
    view.unmount();
    expect(saved(sent, "DELETE")).toEqual([]);
  });

  it("leaves no copy behind when it is closed without it", async () => {
    const { done, sent, view } = open({
      [`POST ${S}/media/from-address`]: [201, { media: media("m9", { permission: "unsure" }) }],
      [`DELETE ${S}/media/m9`]: [200, { removed: true }],
    });
    await tab("By URL");
    await userEvent.type(box(/URL \(web address\)/), "photos.example.org/a.png");
    await press("Get it");
    await shown().findByText("Found it. Oculus saves its own copy.");
    await press("Close");
    expect(done).toHaveBeenCalledWith(undefined);
    view.unmount();
    await waitFor(() => {
      expect(saved(sent, "DELETE").map((s) => s.path)).toEqual([`${S}/media/m9`]);
    });
  });

  it("says in the server's words why an address can't be had", async () => {
    open({
      [`POST ${S}/media/from-address`]: [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["address"], code: "not_found", message: "There is nothing at that address." },
          ],
        },
      ],
    });
    await tab("By URL");
    await userEvent.type(box(/URL \(web address\)/), "photos.example.org/a.png");
    await press("Get it");
    expect((await shown().findByRole("alert")).textContent).toBe(
      "There is nothing at that address.",
    );
  });

  it("is uploaded as one nobody is sure of, and only its answers are sent again when they fail", async () => {
    let fail = true;
    const asked = uploads({ media: media("m9", { permission: "unsure" }) });
    const { done } = open({
      [`PUT ${S}/media/m9/citation`]: (request) => {
        const { citation } = request.body as { citation: object };
        const reply: Reply = fail
          ? [
              422,
              { error: "invalid", issues: [{ path: [], code: "x", message: "Not that date." }] },
            ]
          : [200, { media: media("m9", citation, { version: 2 }) }];
        fail = false;
        return reply;
      },
    });
    await tab("Upload a file");
    await userEvent.upload(
      shown().getByLabelText("Picture file (PNG, JPEG or WebP)"),
      new File(["x"], "berry-crates.png", { type: "image/png" }),
    );
    expect(shown().getByText("berry-crates.png")).toBeTruthy();
    await userEvent.type(box(/What the picture shows/), "Crates");
    await press("Add to the page");
    expect((await shown().findByRole("alert")).textContent).toBe("Not that date.");
    await press("Add to the page");
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
    expect(asked).toEqual([`${S}/media?description=Crates&unsure=1`]);
    // Nobody answered whether it may be shown: the editor is told.
    expect(done.mock.calls[0]?.[0]).toMatchObject({ id: "media:m9", held: true });
  });

  it("is refused before it is sent when it is too large", async () => {
    const asked = uploads({});
    open();
    await tab("Upload a file");
    const file = new File(["x"], "huge.png", { type: "image/png" });
    Object.defineProperty(file, "size", { value: 6 * 1024 * 1024 });
    await userEvent.upload(shown().getByLabelText("Picture file (PNG, JPEG or WebP)"), file);
    await userEvent.type(box(/What the picture shows/), "Crates");
    expect(shown().getByRole("alert").textContent).toContain("larger than 5 MB");
    await press("Add to the page");
    expect(asked).toEqual([]);
  });

  it("can be one the site already has, its answers changed only when they were", async () => {
    const { done, sent } = open();
    await tab("Already on this site");
    const tiles = await shown().findAllByRole("button", { name: /Crates/ });
    expect(tiles).toHaveLength(2);
    expect(tiles[1]?.textContent).toContain("Needs a source");
    await userEvent.click(tiles[0] ?? document.body);
    expect(shown().getByRole("option", { name: "Nobody has said yet" })).toBeTruthy();
    await press("Add to the page");
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
    expect(saved(sent, "PUT")).toEqual([]);
  });
});
