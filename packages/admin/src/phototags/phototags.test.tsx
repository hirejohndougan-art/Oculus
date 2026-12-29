// @vitest-environment jsdom
// The photo tagger on the record page (T-195c, D-471): boxes from two
// corners and from percentages typed, what a save sends; the tags of the
// chosen picture listed by number with people linked and a hidden person
// never named; a new tag typed and saved with expectedVersion 0; a tag
// removed after asking; nothing drawn for a record with no pictures and no
// tags; values shown as text. Every name is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, type Reply } from "../testing.fixtures";
import { boxFromCorners, boxFromPercent, percentText, tagBody } from "./model";
import { PhotoTagger } from "./PhotoTagger";
import { TaggingLists } from "./TaggingLists";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITE = "00000000-0000-4000-8000-000000000001";
const ASSET = "11111111-1111-4111-8111-111111111111";
const FILE = "22222222-2222-4222-8222-222222222222";
const ADA = "33333333-3333-4333-8333-333333333333";
const TAG1 = "44444444-4444-4444-8444-444444444444";
const TAG2 = "55555555-5555-4555-8555-555555555555";
const NEW = "66666666-6666-4666-8666-666666666666";

const region = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
const tag = (over: Record<string, unknown>) => ({
  fileId: FILE,
  assetId: ASSET,
  page: null,
  region,
  name: null,
  unidentified: false,
  note: null,
  staffOnly: false,
  version: 1,
  updatedAt: "2026-12-14T10:00:00.000Z",
  canEdit: true,
  ...over,
});

const FILES: Reply = [
  200,
  {
    files: [
      {
        id: FILE,
        name: "picnic.jpg",
        size: 100,
        mediaType: "image/jpeg",
        createdAt: "2026-12-14T10:00:00.000Z",
        scan: "clean",
      },
    ],
    maxFileBytes: null,
  },
];

const MESSAGE = "77777777-7777-4777-8777-777777777777";

function show(
  routes: Record<string, Reply>,
  canEdit = true,
  fromMessage?: { siteId: string; messageId: string },
) {
  const sent = fakeServer({ [`GET /api/records/${ASSET}/files`]: FILES, ...routes });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PhotoTagger
          siteId={SITE}
          recordId={ASSET}
          kind="digital_asset"
          title="Invented picnic scan"
          canEdit={canEdit}
          fromMessage={fromMessage}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

describe("the tagger's helpers", () => {
  it("makes a box from two corners in any order, inside the picture", () => {
    expect(boxFromCorners({ x: 0.5, y: 0.6 }, { x: 0.1, y: 0.2 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.4,
      h: 0.4,
    });
    expect(boxFromCorners({ x: -0.2, y: 0.9 }, { x: 0.3, y: 1.4 })).toEqual({
      x: 0,
      y: 0.9,
      w: 0.3,
      h: 0.1,
    });
    expect(boxFromCorners({ x: 0.5, y: 0.5 }, { x: 0.502, y: 0.7 })).toBeUndefined();
  });

  it("reads four percentages, and refuses a box past the picture's edge", () => {
    expect(boxFromPercent({ x: "10", y: "20", w: "30", h: "40" })).toEqual(region);
    expect(boxFromPercent({ x: "12,5", y: "0", w: "10", h: "10" })?.x).toBe(0.125);
    expect(boxFromPercent({ x: "80", y: "0", w: "30", h: "10" })).toBeUndefined();
    expect(boxFromPercent({ x: "", y: "0", w: "30", h: "10" })).toBeUndefined();
    expect(percentText(region)).toEqual({ x: "10", y: "20", w: "30", h: "40" });
  });

  it("sends exactly one subject, the note only when typed", () => {
    const base = { fileId: FILE, region, note: " ", staffOnly: false };
    expect(tagBody({ ...base, subject: { kind: "person" } })).toBe("no_person");
    expect(tagBody({ ...base, subject: { kind: "name", name: "  " } })).toBe("no_name");
    expect(tagBody({ ...base, subject: { kind: "unidentified" }, note: " man, left " })).toEqual({
      fileId: FILE,
      region,
      unidentified: true,
      note: "man, left",
      staffOnly: false,
    });
    expect(
      tagBody({ ...base, page: 2, subject: { kind: "person", person: { id: ADA, title: "A" } } }),
    ).toEqual({ fileId: FILE, page: 2, region, personId: ADA, staffOnly: false });
  });
});

describe("PhotoTagger", () => {
  it("shows nothing for a record with no pictures and no tags", async () => {
    const sent = show({
      [`GET /api/records/${ASSET}/photo-tags`]: [200, { tags: [], history: [] }],
      [`GET /api/records/${ASSET}/files`]: [200, { files: [], maxFileBytes: null }],
    });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("lists the picture's tags by number, people linked, a hidden person never named", async () => {
    show({
      [`GET /api/records/${ASSET}/photo-tags`]: [
        200,
        {
          tags: [
            tag({ id: TAG1, person: { id: ADA, title: "Invented <Ada>" }, staffOnly: true }),
            tag({ id: TAG2, hiddenPerson: true, canEdit: true }),
          ],
          history: [
            {
              occurredAt: "2026-12-14T10:00:00.000Z",
              tagId: TAG1,
              assetId: ASSET,
              action: "added",
              actorName: "Invented Cataloger",
              tag: {},
            },
          ],
        },
      ],
    });
    const list = await screen.findByRole("list", { name: "People tagged in this picture" });
    const [first, second] = within(list).getAllByRole("listitem");
    expect(
      within(first ?? document.body)
        .getByRole("link", { name: "Invented <Ada>" })
        .getAttribute("href"),
    ).toBe(`/sites/${SITE}/records/${ADA}`);
    expect(first?.textContent).toContain("Staff only");
    expect(second?.textContent).toContain("someone you can't see");
    expect(within(second ?? document.body).queryByRole("button")).toBeNull();
    expect(screen.getByRole("img").getAttribute("src")).toBe(
      `/api/records/${ASSET}/files/${FILE}/view`,
    );
    expect(screen.getByRole("list", { name: "Last tag changes" }).textContent).toContain(
      "Tag added by Invented Cataloger",
    );
  });

  it("lets go of a box being drawn when the system takes the pointer over", async () => {
    Element.prototype.setPointerCapture = () => undefined;
    show({ [`GET /api/records/${ASSET}/photo-tags`]: [200, { tags: [], history: [] }] });
    await userEvent.click(await screen.findByRole("button", { name: "Tag a person" }));
    const stage = screen.getByRole("img").parentElement ?? document.body;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    } as DOMRect);
    const drawn = () => stage.querySelectorAll("span").length;
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(stage, { clientX: 50, clientY: 50 });
    expect(drawn()).toBe(1);
    fireEvent.pointerCancel(stage);
    fireEvent.pointerMove(stage, { clientX: 90, clientY: 90 });
    expect(drawn()).toBe(0);
  });

  it("saves a new tag typed in, with expectedVersion 0", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => NEW });
    const sent = show({
      [`GET /api/records/${ASSET}/photo-tags`]: [200, { tags: [], history: [] }],
      [`PUT /api/photo-tags/${NEW}`]: [201, { tag: {} }],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Tag a person" }));
    await user.type(screen.getByRole("textbox", { name: "From the left (%)" }), "10");
    await user.type(screen.getByRole("textbox", { name: "From the top (%)" }), "20");
    await user.type(screen.getByRole("textbox", { name: "Width (%)" }), "30");
    await user.type(screen.getByRole("textbox", { name: "Height (%)" }), "40");
    await user.click(screen.getByRole("button", { name: /Who is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "Not known yet" }));
    await user.type(screen.getByRole("textbox", { name: /^Note/ }), "woman, far right");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")).toBeDefined();
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      tag: { fileId: FILE, region, unidentified: true, note: "woman, far right", staffOnly: false },
      expectedVersion: 0,
    });
  });

  it("names the message open beside it, and says so in the change log (T-196c4)", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => NEW });
    const sent = show(
      {
        [`GET /api/records/${ASSET}/photo-tags`]: [
          200,
          {
            tags: [],
            history: [
              {
                occurredAt: "2026-12-14T10:00:00.000Z",
                tagId: TAG1,
                assetId: ASSET,
                action: "added",
                actorName: "Invented Kim",
                tag: { itemMessage: MESSAGE },
              },
            ],
          },
        ],
        [`PUT /api/photo-tags/${NEW}`]: [201, { tag: {} }],
      },
      true,
      { siteId: SITE, messageId: MESSAGE },
    );
    const user = userEvent.setup();
    expect(await screen.findByText(/from a message from the public/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Tag a person" }));
    await user.type(screen.getByRole("textbox", { name: "From the left (%)" }), "10");
    await user.type(screen.getByRole("textbox", { name: "From the top (%)" }), "20");
    await user.type(screen.getByRole("textbox", { name: "Width (%)" }), "30");
    await user.type(screen.getByRole("textbox", { name: "Height (%)" }), "40");
    await user.click(screen.getByRole("button", { name: /Who is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "Not known yet" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")).toBeDefined();
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
      fromMessage: { siteId: SITE, messageId: MESSAGE },
    });
  });

  it("asks before removing a tag, then sends its version", async () => {
    const sent = show({
      [`GET /api/records/${ASSET}/photo-tags`]: [
        200,
        { tags: [tag({ id: TAG1, name: "Invented Plain", version: 3 })], history: [] },
      ],
      [`DELETE /api/photo-tags/${TAG1}?version=3`]: [204, undefined],
    });
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Remove the tag of Invented Plain" }),
    );
    const panel = await screen.findByRole("region", { name: "Remove this tag?" });
    await user.click(within(panel).getByRole("button", { name: "Remove" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
  });

  it("offers no changes to someone who may not edit", async () => {
    show(
      {
        [`GET /api/records/${ASSET}/photo-tags`]: [
          200,
          { tags: [tag({ id: TAG1, name: "Invented Plain", canEdit: false })], history: [] },
        ],
      },
      false,
    );
    expect(await screen.findByText(/Invented Plain/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("TaggingLists", () => {
  it("asks for the next ones once, however often it is pressed (S-1755)", async () => {
    const photo = (id: string, title: string) => ({
      id,
      title,
      workflowState: "draft",
      itemId: null,
      unidentified: 1,
    });
    const sent = fakeServer({
      "GET /api/photo-tags/unidentified?limit=50": [
        200,
        { records: [photo(ASSET, "First")], next: "50" },
      ],
      "GET /api/photo-tags/unidentified?limit=50&after=50": [
        200,
        { records: [photo(ADA, "Second")] },
      ],
      "GET /api/photo-tags/people-without-photos?limit=50": [200, { records: [] }],
    });
    // An answer that takes a moment, as a real one does.
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      const reply = answer(path, init);
      if (path.endsWith("after=50")) await new Promise((done) => setTimeout(done, 50));
      return reply;
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TaggingLists siteId={SITE} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.dblClick(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Second" })).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    });
    expect(sent.filter((s) => s.path.endsWith("after=50"))).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Second" })).toHaveLength(1);
  });

  it("lists photos with unidentified people linked to their item, and people with no photo", async () => {
    const ITEM = "77777777-7777-4777-8777-777777777777";
    const sent = fakeServer({
      "GET /api/photo-tags/unidentified?limit=50": [
        200,
        {
          records: [
            {
              id: ASSET,
              title: "Invented <reunion> scan",
              workflowState: "draft",
              itemId: ITEM,
              unidentified: 3,
            },
          ],
          next: "50",
        },
      ],
      "GET /api/photo-tags/unidentified?limit=50&after=50": [200, { records: [] }],
      "GET /api/photo-tags/people-without-photos?limit=50": [
        200,
        { records: [{ id: ADA, title: "Invented Ada", workflowState: "published" }] },
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TaggingLists siteId={SITE} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const photos = await screen.findByRole("list", {
      name: "Photos with people not yet identified",
    });
    expect(within(photos).getByRole("link").getAttribute("href")).toBe(
      `/sites/${SITE}/records/${ITEM}`,
    );
    expect(photos.textContent).toContain("Invented <reunion> scan");
    expect(photos.textContent).toContain("3 not identified");
    const people = await screen.findByRole("list", { name: "People with no photo" });
    expect(within(people).getByRole("link", { name: "Invented Ada" })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => {
      expect(sent.map((s) => s.path)).toContain("/api/photo-tags/unidentified?limit=50&after=50");
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    });
  });
});
