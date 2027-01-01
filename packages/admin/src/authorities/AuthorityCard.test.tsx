// @vitest-environment jsdom
// The card a name on the Authorities page opens (S-2870, S-2880): the name as
// it is said, the record's own words in short, what needs attention with a
// button each, its photos in the one viewer, choosing the main one, adding
// one, and an empty frame, never a silhouette, when there is none.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply, type Sent } from "../testing.fixtures";
import { A1, RECORD_ID } from "../records/records.fixtures";
import { initialsOf, recordWords } from "./AuthorityCard";
import { partFor } from "./pictures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADA = "22222222-2222-4222-8222-222222222222";
const MARY = "44444444-4444-4444-8444-444444444444";
const SCAN = "55555555-5555-4555-8555-555555555555";
const FILE = "66666666-6666-4666-8666-666666666666";
const FILE_2 = "77777777-7777-4777-8777-777777777777";

const AUTHORITY = {
  recordId: ADA,
  kind: "agent",
  title: "Marsh, Ada, 1866-1934",
  agentType: "person",
  siteId: SITE_1,
  state: "draft",
  version: 1,
  updatedAt: "2026-12-07T09:00:00.000Z",
  linkedRecords: 1,
  staleLabels: 0,
  hasUri: false,
  attention: ["no_uri", "duplicate"],
};

const field = (key: string, label: string, kind: string, extra = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE = {
  key: "t-agent",
  label: "People",
  appliesTo: ["agent", "digital_asset"],
  fields: [
    field("dates_of_existence", "Dates of existence", "date", { visibility: "staff" }),
    field("history", "History or biography", "long_text"),
    field("description_rules", "Rules", "text"),
    field("places", "Places", "place", { repeatable: true }),
    field("functions", "Functions", "controlled_term", { repeatable: true }),
    field("creator", "Creator", "record_link"),
  ],
};

const RECORD = {
  record: {
    id: ADA,
    kind: "agent",
    agentType: "person",
    title: AUTHORITY.title,
    templateKey: "t-agent",
    siteId: SITE_1,
    fields: {
      dates_of_existence: "1866/1934",
      history: "An invented farmer and shopkeeper.",
      description_rules: "Invented rules",
      places: [{ label: "Dickinson, Texas" }],
      functions: [{ label: "Farmer" }, { label: "Shopkeeper" }],
    },
  },
  version: 1,
  state: "draft",
  can: { edit: true, history: true, publish: true, delete: true },
  inherited: [],
};

const PHOTOS = {
  photos: [
    { fileId: FILE, recordId: SCAN, title: "Strawberry field", state: "draft", source: "own" },
    {
      fileId: FILE_2,
      recordId: SCAN,
      title: "Train day <b>",
      itemId: RECORD_ID,
      state: "published",
      source: "tagged",
      tag: { x: 0.1, y: 0.1, w: 0.1, h: 0.2 },
    },
  ],
  more: false,
  main: { fileId: FILE, chosen: false },
  canChange: true,
};
const NONE = { photos: [], more: false, canChange: true };

const USES = {
  authority: AUTHORITY,
  records: [
    {
      recordId: RECORD_ID,
      title: "Invented railroad papers",
      kind: "object",
      siteId: SITE_1,
      state: "published",
      fields: ["creator"],
      labels: ["Marsh, Ada"],
    },
  ],
  next: null,
  relations: {
    list: [
      {
        field: "spouses",
        label: "Spouse",
        otherId: MARY,
        otherTitle: "Marsh, Mary",
        otherType: "person",
        otherDates: "1870/1940",
        recordedOn: "own",
      },
    ],
    truncated: false,
  },
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/templates": [
      200,
      { templates: [{ key: "t-agent", version: 1, template: TEMPLATE }] },
    ],
    [`GET /api/records/${ADA}`]: [200, RECORD],
    [`GET /api/authorities/${ADA}/uses?limit=50`]: [200, USES],
    [`GET /api/authorities/${ADA}/photos`]: [200, PHOTOS],
    [`GET /api/records/${SCAN}/image-adjustments`]: [
      200,
      { recordId: SCAN, files: [], canAdjust: false },
    ],
    ...routes,
  });
}
const open = () => renderAt(`/sites/${SITE_1}/authorities/${ADA}`);

describe("the card a name opens (S-2870)", () => {
  it("says who it is in the order a name is said, with the record's own words", async () => {
    server();
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Ada Marsh" })).toBeTruthy();
    expect(await screen.findByText("An invented farmer and shopkeeper.")).toBeTruthy();
    expect(screen.getByText("1866 to 1934")).toBeTruthy();
    expect(screen.getByText("Person")).toBeTruthy();
    expect(screen.getByText("On 1 record")).toBeTruthy();
    const facts = [...document.querySelectorAll("dl > div")].map((d) => d.textContent);
    expect(facts).toEqual([
      "Filed underMarsh, Ada, 1866-1934",
      "FunctionsFarmer; Shopkeeper",
      "PlacesDickinson, Texas",
    ]);
    expect(screen.getByRole("link", { name: "Open the record" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${ADA}`,
    );
    expect(
      screen.getByRole("link", { name: "Back to Names and places" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/authorities`);
  });

  it("lists the records that use the name by the part it plays, and the people related to it", async () => {
    server();
    open();
    const used = await screen.findByRole("link", { name: "Invented railroad papers" });
    const row = used.closest("li") as HTMLElement;
    expect(await within(row).findByText("Creator")).toBeTruthy();
    expect(within(row).getByText(/Shown there as Marsh, Ada/)).toBeTruthy();
    const mary = screen.getByRole("link", { name: /^Mary Marsh/ });
    expect(mary.getAttribute("href")).toBe(`/sites/${SITE_1}/authorities/${MARY}`);
    expect(mary.textContent).toBe("MMMary MarshSpouse, 1870 to 1940");
  });

  it("puts what needs attention in plain words, each with its button", async () => {
    const DUP = "88888888-8888-4888-8888-888888888888";
    server({
      "GET /api/authorities?kind=agent&q=Marsh%2C+Ada%2C+1866-1934&limit=50": [
        200,
        {
          kind: "agent",
          counts: { agent: 2, place: 0, event: 0 },
          attentionCounts: { no_uri: 0, stale_label: 0, duplicate: 2, unused: 0 },
          authorities: [AUTHORITY, { ...AUTHORITY, recordId: DUP, title: "Ada Marsh 1866-1934" }],
          next: null,
          truncated: false,
        },
      ],
    });
    open();
    expect(await screen.findByText("Not matched to a national name list yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Find a match" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${ADA}?field=authority_uris`,
    );
    // The merge opens with the search made already.
    await userEvent.click(screen.getByRole("button", { name: "Find the duplicate" }));
    expect(
      await screen.findByRole("button", { name: "Merge Ada Marsh 1866-1934 into this one" }),
    ).toBeTruthy();
  });

  it("is the same card for a place, with no related people", async () => {
    server({
      [`GET /api/authorities/${ADA}/uses?limit=50`]: [
        200,
        {
          authority: {
            ...AUTHORITY,
            kind: "place",
            agentType: null,
            title: "Invented Depot, Dickinson",
            attention: ["unused"],
          },
          records: [],
          next: null,
        },
      ],
      [`GET /api/authorities/${ADA}/photos`]: [200, NONE],
    });
    open();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Invented Depot, Dickinson" }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Related people" })).toBeNull();
    expect(screen.getByRole("button", { name: "Merge a duplicate into this one" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Link names already typed" })).toBeTruthy();
  });
});

describe("the card's photos (S-2880)", () => {
  it("open in the one viewer, with the keyboard kept in it, and go round", async () => {
    server();
    open();
    const field = await screen.findByRole("button", { name: /^Strawberry field/ });
    expect(field.textContent).toContain("Main picture");
    await userEvent.click(screen.getByRole("button", { name: "Train day <b>" }));
    const viewer = await screen.findByRole("dialog", { name: "Train day <b>" });
    expect(within(viewer).getByText("Photo 2 of 2")).toBeTruthy();
    expect(
      within(viewer).getByRole("link", { name: "Open the photo's record" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/${RECORD_ID}`);
    expect(viewer.contains(document.activeElement)).toBe(true);
    await userEvent.click(within(viewer).getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("dialog", { name: "Strawberry field" })).toBeTruthy();
    // Zoom by its buttons.
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("150%")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("offer the main picture and which part shows, sent only on Use this part", async () => {
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        naturalWidth = 1000;
        naturalHeight = 500;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const sent = server({
      [`PUT /api/authorities/${ADA}/main-picture`]: [
        200,
        { ...PHOTOS, main: { fileId: FILE_2, chosen: true, part: { x: 0, y: 0, w: 0.2, h: 0.5 } } },
      ],
    });
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Train day <b>" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Make this the main picture" }),
    );
    const chooser = await screen.findByRole("dialog", { name: "Which part of the photo shows?" });
    const slider = await within(chooser).findByRole("slider", { name: "Left to right" });
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(slider, { target: { value: "100" } });
    await userEvent.click(within(chooser).getByRole("button", { name: "Use this part" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    const body = sent.find((s) => s.method === "PUT")?.body as {
      fileId: string;
      part: { x: number; w: number };
    };
    expect(body.fileId).toBe(FILE_2);
    // Moved to the right edge, and no further.
    expect(body.part.x + body.part.w).toBeCloseTo(1, 3);
    const now = screen.getByRole("button", { name: /^Train day <b>/ });
    expect(now.textContent).toContain("Main picture");
  });

  it("show an empty frame that asks for one, and add it as a scan of the record", async () => {
    let photos: unknown = NONE;
    const sent = server({
      [`GET /api/authorities/${ADA}/photos`]: () => [200, photos],
      "POST /api/records": [201, { record: { id: SCAN }, version: 1 }],
    });
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = {};
        status = 201;
        responseText = JSON.stringify({ version: 2 });
        onload: (() => void) | null = null;
        open = vi.fn();
        setRequestHeader = vi.fn();
        getResponseHeader = () => null;
        send() {
          photos = PHOTOS;
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    open();
    expect((await screen.findAllByRole("button", { name: "Add a photo" })).length).toBe(2);
    expect(screen.getByText(/^No photos yet\. Photos they are tagged in/)).toBeTruthy();
    expect(document.querySelector("main img")).toBeNull();
    const input = document.querySelector<HTMLInputElement>("input[type=file]");
    if (input === null) throw new Error("no file field");
    await userEvent.upload(input, new File(["x"], "ada.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText(/^The photo was added\./)).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/records")?.body).toMatchObject({
      record: { kind: "digital_asset", represents: ADA, title: "ada", templateKey: "t-agent" },
    });
    expect(await screen.findByRole("button", { name: /^Strawberry field/ })).toBeTruthy();
  });

  it("offer nothing to change to someone who may only read", async () => {
    server({ [`GET /api/authorities/${ADA}/photos`]: [200, { ...NONE, canChange: false }] });
    open();
    expect(await screen.findByText(/^No photos yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a photo" })).toBeNull();
  });

  it("say so when they can't be read, and the card stays", async () => {
    server({ [`GET /api/authorities/${ADA}/photos`]: [500, { error: "internal" }] });
    open();
    expect(await screen.findByRole("heading", { level: 1, name: "Ada Marsh" })).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Open the record" })).toBeTruthy();
  });
});

describe("the card's plain helpers", () => {
  it("find a story and short facts in any form", () => {
    const words = recordWords(
      [
        field("about", "About it", "long_text"),
        field("built", "Built", "text"),
        field("private_note", "Private", "long_text", { visibility: "staff" }),
      ] as never,
      { about: "A depot.", built: "1890", private_note: "x" },
    );
    expect(words).toEqual({ bio: "A depot.", facts: [{ name: "Built", text: "1890" }] });
    expect(recordWords([], {})).toEqual({ facts: [] });
  });

  it("make initials of a name's first and last words", () => {
    expect(initialsOf("Ada Marsh")).toBe("AM");
    expect(initialsOf("T. (Thomas) Cadell")).toBe("TC");
    expect(initialsOf("Plato")).toBe("P");
    expect(initialsOf("1890")).toBe("");
  });

  it("find a tagged person on a picture turned since", () => {
    const photo = {
      fileId: FILE,
      recordId: SCAN,
      title: "x",
      state: "draft",
      source: "tagged",
      tag: { x: 0, y: 0, w: 0.1, h: 0.1 },
    } as const;
    const size = { width: 1000, height: 1000 };
    // The top left corner; a quarter turn right puts it at the top right.
    expect(partFor(photo, size).x).toBe(0);
    const adjust = {
      turns: 1,
      flip: false,
      brightness: 0,
      contrast: 0,
      invert: false,
      greyscale: false,
    } as const;
    const turned = partFor({ ...photo, adjust }, size);
    expect(turned.x + turned.w).toBeCloseTo(1, 3);
    expect(turned.y).toBe(0);
  });
});
