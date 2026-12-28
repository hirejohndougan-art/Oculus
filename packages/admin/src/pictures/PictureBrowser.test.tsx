// @vitest-environment jsdom
// Design › Pictures, the media browser (S-2810): the site's own pictures and
// the archive's found, filed, answered for, renamed, replaced and taken away,
// and several added at once. Every name is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, SITE_1, type Handler, type Reply } from "../testing.fixtures";
import { PictureBrowser } from "./PictureBrowser";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const S = `/api/sites/${SITE_1}`;
const FOLDER = "f0f0f0f0-1111-4222-8333-444455556666";
const media = (id: string, description: string, more: object = {}) => ({
  ...{ id, description, size: 1_258_291, mediaType: "image/png", width: 1200, height: 400 },
  ...{ version: 1, setAt: "2026-12-28T00:00:00.000Z", scan: "clean", citation: {}, folderId: null },
  ...more,
});
const LAMP = media("m1", "A lamp", {
  citation: { title: "The harbour lamp", holder: "Example State Library", permission: "credit" },
});
const CRATES = media("m2", "berry crates", { citation: { permission: "unsure" } });
const FERRY = media("m3", "A ferry", { folderId: FOLDER });
const FARMS = {
  ...{ kind: "page", id: "p1", name: "Farms", live: true },
  exhibit: { id: "e1", name: "The History of Example" },
};

interface World {
  media: object[];
  folders: object[];
  archive: object[];
  uses: Record<string, object[]>;
}
const world = (): World => ({
  media: [LAMP, CRATES, FERRY],
  folders: [{ id: FOLDER, name: "Headers" }],
  archive: [{ recordId: "r1", title: "An invented depot", folderId: null, kept: false }],
  uses: { m1: [FARMS], r1: [{ kind: "page", id: "p2", name: "Trains", live: false }] },
});

function open(w: World = world(), routes: Record<string, Reply | Handler> = {}) {
  const sent = fakeServer({
    [`GET ${S}/media`]: () => [200, { media: w.media }],
    [`GET ${S}/pictures`]: () => [200, { folders: w.folders, archive: w.archive, uses: w.uses }],
    "GET /api/records/r1/files": [200, { files: [{ id: "f1", mediaType: "image/png" }] }],
    [`GET ${S}/shown-records/r1/source`]: [
      200,
      { source: { caption: "", source: "Source: Example Archives", entry: "" } },
    ],
    ...routes,
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PictureBrowser siteId={SITE_1} publicOrigin="https://archives.example.org" />
    </QueryClientProvider>,
  );
  const names = () =>
    within(screen.getByRole("list", { name: "Pictures" }))
      .getAllByRole("button")
      .map((b) => b.textContent);
  return { sent, names };
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const shelf = (name: string | RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Which pictures" })).getByRole("button", {
      name,
    }),
  );
const panel = (name: string) => screen.findByRole("region", { name: `About ${name}` });
const changes = (sent: ReturnType<typeof open>["sent"]) =>
  sent.filter((s) => s.method !== "GET").map((s) => [s.method, s.path, s.body]);

/** Uploads go out by XMLHttpRequest: each answered in turn. */
function uploads(answers: readonly [number, object][]) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  class FakeXhr {
    upload: { onprogress: ((e: object) => void) | null } = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    private url = "";
    private headers: Record<string, string> = {};
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send() {
      const [status, body] = answers[asked.length] ?? [500, {}];
      asked.push({ url: this.url, headers: this.headers });
      setTimeout(() => {
        this.upload.onprogress?.({ loaded: 1, total: 2, lengthComputable: true });
        this.status = status;
        this.responseText = JSON.stringify(body);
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

describe("the pictures, found (S-2810)", () => {
  it("are the site's own and the archive's, by folder, by use and by any word about them", async () => {
    const { names } = open();
    await screen.findByRole("list", { name: "Pictures" });
    expect(names()).toEqual([
      "The harbour lamp",
      "berry cratesNeeds a source",
      "A ferry",
      "An invented depot",
    ]);
    await shelf(/^From the archive/);
    expect(names()).toEqual(["An invented depot"]);
    await shelf(/^Not used anywhere 2|^Not used anywhere2/);
    expect(names()).toEqual(["berry cratesNeeds a source", "A ferry"]);
    await shelf(/^Needs a source/);
    expect(names()).toEqual(["berry cratesNeeds a source"]);
    await shelf(/^Headers/);
    expect(names()).toEqual(["A ferry"]);
    await shelf(/^All pictures/);
    // Who holds it, and the exhibit it is in, are words about it too.
    const find = screen.getByRole("textbox", { name: "Find a picture" });
    await userEvent.type(find, "state LIBRARY");
    expect(names()).toEqual(["The harbour lamp"]);
    await userEvent.clear(find);
    await userEvent.type(find, "history farms");
    expect(names()).toEqual(["The harbour lamp"]);
    await userEvent.type(find, " nothing");
    expect(screen.getByText("No pictures here.")).toBeTruthy();
  });

  it("can be a list, with where each is used and its size", async () => {
    open();
    await screen.findByRole("list", { name: "Pictures" });
    await press("List");
    const row = screen.getByRole("row", { name: /The harbour lamp/ });
    expect(
      within(row)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["", "1 place", "", "1.2 MB"]);
    expect(
      within(screen.getByRole("row", { name: /An invented depot/ })).getByText(
        "Kept with its record",
      ),
    ).toBeTruthy();
  });

  it("show no picture that is being checked for viruses, or failed", async () => {
    open({
      ...world(),
      media: [
        media("m4", "Waiting", { scan: "pending" }),
        media("m5", "Bad", { scan: "infected" }),
      ],
    });
    expect(await screen.findByText("Being checked for viruses.")).toBeTruthy();
    expect(screen.getByText("This picture didn't pass the virus check.")).toBeTruthy();
  });
});

describe("folders (S-2810)", () => {
  it("are made, renamed and deleted only after asking", async () => {
    const w = world();
    const { sent } = open(w, {
      [`POST ${S}/picture-folders`]: () => {
        w.folders = [...w.folders, { id: "f2", name: "News" }];
        return [201, { id: "f2", name: "News" }];
      },
      [`PUT ${S}/picture-folders/f2`]: () => {
        w.folders = [w.folders[0] ?? {}, { id: "f2", name: "Letters" }];
        return [200, { id: "f2", name: "Letters" }];
      },
      [`DELETE ${S}/picture-folders/f2`]: () => {
        w.folders = w.folders.slice(0, 1);
        return [200, { removed: true }];
      },
    });
    await screen.findByRole("list", { name: "Pictures" });
    await press("New folder");
    await userEvent.type(screen.getByRole("textbox", { name: "Folder name" }), "News");
    await press("Save");
    // It opens on it, empty.
    expect(await screen.findByText("No pictures here.")).toBeTruthy();
    await press("Rename folder");
    const name = screen.getByRole("textbox", { name: "Folder name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Letters");
    await press("Save");
    await screen.findByRole("button", { name: /^Letters/ });
    await press("Delete folder");
    expect(screen.getByText(/Delete the folder "Letters"\?/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await press("Delete folder");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /^Letters/ })).toBeNull();
    });
    expect(changes(sent)).toEqual([
      ["POST", `${S}/picture-folders`, { name: "News" }],
      ["PUT", `${S}/picture-folders/f2`, { name: "Letters" }],
      ["DELETE", `${S}/picture-folders/f2`, undefined],
    ]);
  });
});

describe("one picture (S-2810)", () => {
  it("says where it is used, its source and size, and is renamed and filed", async () => {
    const w = world();
    const { sent } = open(w, {
      [`PUT ${S}/media/m1/citation`]: (put) => {
        const { citation } = put.body as { citation: object };
        w.media = [{ ...LAMP, citation, version: 2 }, CRATES, FERRY];
        return [200, { media: w.media[0] }];
      },
      [`PUT ${S}/media/m1/folder`]: [200, { folderId: FOLDER }],
    });
    await userEvent.click(await screen.findByRole("button", { name: "The harbour lamp" }));
    const about = within(await panel("The harbour lamp"));
    expect(about.getByText("The History of Example exhibit", { exact: false }).textContent).toBe(
      "The History of Example exhibit, Farms page",
    );
    expect(about.getByText("The harbour lamp. Example State Library.")).toBeTruthy();
    expect(about.getByText("1.2 MB, 1200 × 400 pixels")).toBeTruthy();
    const name = about.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Lamp, 1909");
    await press("Save name");
    expect(await screen.findByText("Name saved.")).toBeTruthy();
    await userEvent.selectOptions(about.getByLabelText("Folder"), "Headers");
    expect(await screen.findByText("Moved.")).toBeTruthy();
    expect(changes(sent)).toEqual([
      [
        "PUT",
        `${S}/media/m1/citation`,
        {
          description: "A lamp",
          citation: { title: "Lamp, 1909", holder: "Example State Library", permission: "credit" },
        },
      ],
      ["PUT", `${S}/media/m1/folder`, { folderId: FOLDER }],
    ]);
    expect(sent.find((s) => s.method === "PUT")?.headers["if-match"]).toBe('"v1"');
  });

  it("closes its details when it is pressed again", async () => {
    open();
    const lamp = await screen.findByRole("button", { name: "The harbour lamp" });
    await userEvent.click(lamp);
    await panel("The harbour lamp");
    await userEvent.click(lamp);
    expect(screen.queryByRole("region", { name: /^About/ })).toBeNull();
  });

  it("is deleted only after saying every place that uses it", async () => {
    const w = world();
    const { sent } = open(w, {
      [`DELETE ${S}/media/m1`]: () => {
        w.media = [CRATES, FERRY];
        return [200, { removed: true }];
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "The harbour lamp" }));
    await press("Delete");
    const asked = within(screen.getByRole("group", { name: "Before it goes" }));
    expect(asked.getByText(/It is used in 1 place, which will show nothing there/)).toBeTruthy();
    expect(asked.getByRole("listitem").textContent).toContain("Farms page");
    await userEvent.click(asked.getByRole("button", { name: "Keep it" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await press("Delete");
    await press("Delete it");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "The harbour lamp" })).toBeNull();
    });
    expect(screen.queryByRole("region", { name: /^About/ })).toBeNull();
  });

  it("is replaced in its place, from the version read, and its link copied", async () => {
    const written: string[] = [];
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
      written.push(text);
      return Promise.resolve();
    });
    open();
    const asked = uploads([[200, { media: { ...CRATES, version: 2 } }]]);
    await user.click(await screen.findByRole("button", { name: /berry crates/ }));
    const about = await panel("berry crates");
    fireEvent.change(within(about).getByLabelText("Another picture in its place"), {
      target: { files: [new File(["x"], "new.png", { type: "image/png" })] },
    });
    expect(await screen.findByText(/Replaced everywhere it is used/)).toBeTruthy();
    expect(asked[0]?.url).toBe(`${S}/media/m2/replace`);
    expect(asked[0]?.headers["if-match"]).toBe('"v1"');
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByText(/It opens for visitors once someone says/)).toBeTruthy();
    expect(written).toEqual(["https://archives.example.org/site/media/m2"]);
  });

  it("of the archive stays its record's: turned there, filed here, and taken out only when kept", async () => {
    const w = world();
    const { sent } = open(w, {
      [`PUT ${S}/pictures/archive/r1`]: () => {
        w.archive = [{ recordId: "r1", title: "An invented depot", folderId: FOLDER, kept: true }];
        return [200, { folderId: FOLDER }];
      },
      [`DELETE ${S}/pictures/archive/r1`]: [200, { removed: true }],
    });
    await userEvent.click(await screen.findByRole("button", { name: "An invented depot" }));
    const about = within(await panel("An invented depot"));
    expect(await about.findByText("Example Archives, filled in from its record")).toBeTruthy();
    expect(about.getByText("Trains page (not live yet)")).toBeTruthy();
    expect(about.getByRole("link").getAttribute("href")).toBe(`/sites/${SITE_1}/records/r1`);
    for (const name of ["Turn, crop", "Replace", "Delete", "Take it out"])
      expect(about.queryByRole("button", { name })).toBeNull();
    await userEvent.selectOptions(about.getByLabelText("Folder"), "Headers");
    await userEvent.click(await about.findByRole("button", { name: "Take it out" }));
    await press("Take it out of Pictures");
    await waitFor(() => {
      expect(changes(sent).map(([method]) => method)).toEqual(["PUT", "DELETE"]);
    });
  });
});

describe("adding several at once (S-2810)", () => {
  const png = (name: string) => new File(["x"], name, { type: "image/png" });

  it("sends them one after another into the folder being looked at, and asks each for its source", async () => {
    const { sent } = open(world(), {
      [`PUT ${S}/media/a1/folder`]: [200, { folderId: FOLDER }],
      [`PUT ${S}/media/a2/folder`]: [200, { folderId: FOLDER }],
      [`PUT ${S}/media/a1/citation`]: (put) => [
        200,
        {
          media: media("a1", "Crates", {
            citation: (put.body as { citation: object }).citation,
            version: 3,
          }),
        },
      ],
    });
    const asked = uploads([
      [201, { media: media("a1", "picnic 1", { citation: { permission: "unsure" } }) }],
      [201, { media: media("a2", "depot train", { citation: { permission: "unsure" } }) }],
    ]);
    await screen.findByRole("list", { name: "Pictures" });
    await shelf(/^Headers/);
    await press("Add pictures");
    const drop = screen.getByRole("region", { name: "Add pictures" });
    fireEvent.drop(drop, {
      dataTransfer: {
        files: [
          png("picnic-1.jpg"),
          new File(["x"], "notes.pdf", { type: "application/pdf" }),
          png("depot_train.png"),
        ],
      },
    });
    const items = () =>
      within(screen.getByRole("list", { name: "Pictures being added" }))
        .getAllByRole("listitem")
        .map((li) => within(li).getByRole("status").textContent);
    await waitFor(() => {
      expect(items()).toEqual(["Needs a source", "Not added", "Needs a source"]);
    });
    expect(asked.map((a) => a.url)).toEqual([
      `${S}/media?description=picnic%201&unsure=1`,
      `${S}/media?description=depot%20train&unsure=1`,
    ]);
    await press("Say where it came from: picnic-1.jpg");
    const dialog = within(await screen.findByRole("dialog", { name: "Where it came from" }));
    await userEvent.type(
      dialog.getByRole("textbox", { name: /What the picture shows/ }),
      "A picnic",
    );
    await userEvent.selectOptions(dialog.getByLabelText("May we show it?"), "permission");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(items()).toEqual(["Done", "Not added", "Needs a source"]);
    });
    const put = sent.find((s) => s.path === `${S}/media/a1/citation`);
    expect(put?.body).toEqual({ description: "A picnic", citation: { permission: "permission" } });
    // Filed since it was sent: its second version.
    expect(put?.headers["if-match"]).toBe('"v2"');
  });

  it("says in the server's words why one wasn't added, and carries on with the next", async () => {
    open();
    uploads([
      [
        422,
        {
          error: "invalid",
          issues: [{ path: ["file"], code: "not_a_media_image", message: "Not that kind." }],
        },
      ],
      [201, { media: media("a2", "two", { citation: { permission: "unsure" } }) }],
    ]);
    await screen.findByRole("list", { name: "Pictures" });
    await press("Add pictures");
    await userEvent.upload(screen.getByLabelText("Choose files", { selector: "input" }), [
      png("one.png"),
      png("two.png"),
    ]);
    expect(await screen.findByText("Not that kind.")).toBeTruthy();
    expect(await screen.findByText("Needs a source", { selector: "[role=status]" })).toBeTruthy();
  });

  it("keeps an item of the archive by its record", async () => {
    const { sent } = open(world(), {
      [`GET ${S}/shown-records?*`]: [200, { records: [{ recordId: "r2", title: "A family" }] }],
      [`GET ${S}/shown-records/r2/source`]: [
        200,
        { source: { caption: "A family", source: "Source: X", entry: "A family. X." } },
      ],
      "GET /api/records/r2/files": [200, { files: [{ id: "f2", mediaType: "image/png" }] }],
      [`PUT ${S}/pictures/archive/r2`]: [200, { folderId: null }],
    });
    await screen.findByRole("list", { name: "Pictures" });
    await press("Add pictures");
    await userEvent.click(
      within(screen.getByRole("region", { name: "Add pictures" })).getByRole("button", {
        name: "From the archive",
      }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: "From the archive" }));
    await userEvent.type(dialog.getByRole("textbox", { name: "Find it in your archive" }), "fam");
    await userEvent.click(await dialog.findByRole("button", { name: "A family" }));
    await userEvent.click(await dialog.findByRole("button", { name: "Add to Pictures" }));
    await waitFor(() => {
      expect(changes(sent)).toEqual([["PUT", `${S}/pictures/archive/r2`, { folderId: null }]]);
    });
    // Back at the pictures.
    expect(await screen.findByRole("list", { name: "Pictures" })).toBeTruthy();
  });
});
