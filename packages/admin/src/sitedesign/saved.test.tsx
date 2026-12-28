// @vitest-environment jsdom
// What is typed while a Design form's save is on its way isn't said to be
// saved, stays in the form, and goes with the next save (S-1459b). Each
// form's save is held until the test lets its answer arrive. Every name is
// invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  me,
  ORG_A,
  renderAt,
  SITE_1,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { pagesStore } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AT = `/api/sites/${SITE_1}`;
const DESIGN = `/sites/${SITE_1}/design`;
const id = (n: number) => `1a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const EXHIBIT = {
  id: id(90),
  title: "Saving the depot",
  coverPageId: id(1),
  pageIds: [],
  header: { blocks: [] },
  menu: [],
};
const COVER = { id: id(1), title: "The depot", address: "/depot", blocks: [] };
const POST = {
  id: id(50),
  post: { title: "Reopens", slug: "reopens", date: "2026-12-01", paragraphs: ["Open again."] },
  state: "published",
  version: 3,
};
const EVENT = {
  id: id(60),
  event: {
    title: "Open day",
    startsAt: "2030-05-01T15:00:00.000Z",
    endsAt: "2030-05-01T17:00:00.000Z",
    paragraphs: ["Come in."],
  },
  state: "published",
  version: 5,
  importedFrom: null,
};
const HEADER = { header: { blocks: [] }, footer: { blocks: [] } };

/** Design at `path`, every save's answer held until `arrive`. */
function held(path: string) {
  let version = 6;
  const drafted =
    (part: string, key: string) =>
    (put: Sent): Reply => {
      version += 1;
      return [200, { [part]: { [key]: put.body, version, basedOn: 1, changedAt: "x" } }];
    };
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET ${AT}/theme`]: [200, { settings: null }],
    ...pagesStore(SITE_1, { pages: [COVER], exhibits: [EXHIBIT] }).routes,
    [`GET ${AT}/design`]: [200, { draft: { theme: null } }],
    [`GET ${AT}/media`]: [200, { media: [] }],
    [`GET ${AT}/header-footer`]: [200, { headerFooter: HEADER, version: 1 }],
    [`PUT ${AT}/design/header-footer`]: drafted("headerFooter", "headerFooter"),
    [`GET ${AT}/field-display`]: [
      200,
      {
        display: { hidden: {} },
        version: 1,
        templates: [
          {
            key: "t-object",
            label: "Object",
            fields: [
              { key: "maker", label: "Maker", hideable: true },
              { key: "note", label: "Note", hideable: true },
            ],
          },
        ],
      },
    ],
    [`PUT ${AT}/design/field-display`]: drafted("fieldDisplay", "display"),
    [`GET ${AT}/search`]: [
      200,
      { settings: { indexing: "allow", description: "An archive" }, version: 1 },
    ],
    [`PUT ${AT}/search`]: (put) => [200, { settings: put.body, version: (version += 1) }],
    [`GET ${AT}/news`]: [200, { posts: [POST] }],
    [`PUT ${AT}/news/${POST.id}`]: (put) => [
      200,
      { post: { ...POST, post: put.body, version: (version += 1) } },
    ],
    [`GET ${AT}/events`]: [200, { events: [EVENT] }],
    [`PUT ${AT}/events/${EVENT.id}`]: (put) => [
      200,
      { event: { ...EVENT, event: put.body, version: (version += 1) } },
    ],
  });
  const answer = globalThis.fetch;
  const waiting: (() => void)[] = [];
  vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
    const reply = await answer(...asked);
    if (asked[1]?.method === "PUT") {
      await new Promise<void>((done) => {
        waiting.push(done);
      });
    }
    return reply;
  });
  renderAt(`${DESIGN}${path}`);
  return {
    puts: () => sent.filter((s) => s.method === "PUT"),
    /** Waits for the `n`th save to be on its way. */
    going: (n: number) =>
      waitFor(
        () => {
          expect(waiting).toHaveLength(n);
        },
        // What saves by itself rests a moment first.
        { timeout: 4_000 },
      ),
    arrive: (n: number) => {
      waiting[n - 1]?.();
    },
  };
}

const field = (name: RegExp) => screen.findByRole<HTMLInputElement>("textbox", { name });
const press = async (name: string | RegExp) => {
  await userEvent.click(await screen.findByRole("button", { name }));
};

interface Form {
  readonly name: string;
  readonly path: string;
  readonly save: string;
  readonly said: RegExp;
  /** Opens the form, when it isn't open already. */
  readonly open?: () => Promise<void>;
  /** A change of the form. */
  readonly change: () => Promise<void>;
}
const typed =
  (name: RegExp, words = "!") =>
  async () => {
    await userEvent.type(await field(name), words);
  };
const FORMS: readonly Form[] = [
  {
    name: "Headers and footers",
    path: "/headers-footers",
    save: "Save header and footer",
    said: /Header and footer saved/,
    change: typed(/What it says/),
  },
  {
    name: "Search engines",
    path: "/search",
    save: "Save",
    said: /The public site uses these now/,
    change: typed(/one or two sentences/),
  },
  {
    name: "Fields shown",
    path: "/page-templates",
    save: "Save fields shown",
    said: /Fields saved/,
    change: async () => {
      await userEvent.click(await screen.findByRole("checkbox", { name: "Note" }));
    },
  },
  {
    name: "Arrange a page",
    path: "/pages/item/parts",
    save: "Save this page",
    said: /Saved/,
    change: async () => {
      await press("Move Rights up");
    },
  },
  {
    name: "News",
    path: "/news",
    save: "Save the post",
    said: /Post saved/,
    open: () => press("Edit Reopens"),
    change: typed(/Title/),
  },
  {
    name: "Events",
    path: "/events",
    save: "Save the event",
    said: /Event saved/,
    open: () => press("Edit Open day"),
    change: typed(/Title/),
  },
  {
    name: "an exhibit's card",
    path: `/exhibits/${EXHIBIT.id}/card`,
    save: "Save card",
    said: /Saved/,
    change: typed(/Name/),
  },
];
/** The parts of an exhibit's Overview, which have no button: they save by themselves (S-2950). */
const BY_THEMSELVES = [
  { name: "an exhibit's name and days", part: "Name and description", change: typed(/Name/) },
  {
    name: "an exhibit's touch screen",
    part: "Touch screen in the museum",
    change: async () => {
      await press(/Go back to the start after/);
      const other = (await screen.findAllByRole("option")).find(
        (o) => o.getAttribute("aria-selected") !== "true",
      );
      if (other !== undefined) await userEvent.click(other);
    },
  },
];

describe("what is typed during a save", () => {
  it.each(FORMS)("isn't said to be saved: $name", async (form) => {
    const { going, arrive, puts } = held(form.path);
    await form.open?.();
    await form.change();
    await press(form.save);
    await going(1);
    await form.change();
    arrive(1);
    const save = screen.getByRole<HTMLButtonElement>("button", { name: form.save });
    await waitFor(() => {
      expect(save.disabled).toBe(false);
    });
    // Still in the form, which says nothing of being saved.
    expect(screen.queryByText(form.said)).toBeNull();
    await press(form.save);
    await going(2);
    arrive(2);
    expect(await screen.findByText(form.said)).toBeTruthy();
    const [first, second] = puts();
    expect(second?.body).not.toEqual(first?.body);
    // From the version the first save made, so it isn't refused as someone else's.
    if (second?.headers["if-match"] !== undefined) {
      expect(second.headers["if-match"]).toBe('"v7"');
    }
  });

  it.each(BY_THEMSELVES)("isn't said to be saved by itself: $name", async ({ part, change }) => {
    const { going, arrive, puts } = held(`/exhibits/${EXHIBIT.id}/overview`);
    await change();
    await going(1);
    await change();
    arrive(1);
    const region = within(screen.getByRole("region", { name: part }));
    await waitFor(() => {
      expect(region.queryByText("Saving…")).toBeNull();
    });
    expect(region.queryByText(/^Saved by itself, /)).toBeNull();
    // It goes with the next save, which nobody asks for.
    await going(2);
    arrive(2);
    expect(await region.findByText(/^Saved by itself, /)).toBeTruthy();
    const [first, second] = puts();
    expect(second?.body).not.toEqual(first?.body);
  });

  it("stays out of the way when nothing was typed", async () => {
    const { going, arrive } = held("/news");
    await press("Edit Reopens");
    const form = screen.getByRole("form", { name: "Edit the post" });
    await userEvent.type(within(form).getByRole("textbox", { name: /Title/ }), "!");
    await press("Save the post");
    await going(1);
    arrive(1);
    expect(await screen.findByText("Post saved.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Edit the post" })).toBeNull();
  });
});
