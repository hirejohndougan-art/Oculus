// @vitest-environment jsdom
// Exhibitions (T-154b, D-316): the list with its overlap mark, one
// exhibition's form sent whole with If-Match and empty boxes left out, a
// new one made with POST, a missing one answered plainly, an object's
// exhibition history on its record page, and names shown as text.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, type Handler, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import { exhibitionBody } from "./ExhibitionScreen";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EX = "12121212-1212-4212-8212-121212121212";
const LANTERN = "11111111-1111-4111-8111-111111111111";
const CURATOR = "22222222-2222-4222-8222-222222222222";

const VIEW = {
  exhibition: {
    id: EX,
    organizationId: "33333333-3333-4333-8333-333333333333",
    number: "EX-1",
    title: "Invented railroad days <img src=x onerror=alert(1)>",
    type: "temporary",
    status: "installed",
    opensOn: "2026-03-01",
    closesOn: "2026-06-30",
    curatorIds: [CURATOR],
    objects: [{ recordId: LANTERN, section: "Depot", case: "Case 3" }],
  },
  version: 4,
  updatedAt: "2026-12-07T10:00:00.000Z",
  overlaps: [
    {
      recordId: LANTERN,
      exhibitionId: "44444444-4444-4444-8444-444444444444",
      number: "EX-2",
      title: "Invented second show",
    },
  ],
  titles: { [LANTERN]: "Invented lantern", [CURATOR]: "Invented Curator" },
};

function server(routes: Record<string, Reply | Handler> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/exhibitions": [200, { exhibitions: [VIEW] }],
    ...routes,
  });
}

describe("Exhibitions", () => {
  it("lists them with type, status, dates and an overlap mark", async () => {
    server();
    const { container } = renderAt("/exhibitions");
    const link = await screen.findByRole("link", { name: VIEW.exhibition.title });
    expect(link.getAttribute("href")).toBe(`/exhibitions/${EX}`);
    const row = link.closest("tr") as HTMLElement;
    expect(within(row).getByText("Installed")).toBeTruthy();
    expect(within(row).getByText("2026-03-01 to 2026-06-30")).toBeTruthy();
    expect(within(row).getByText("Also shown elsewhere")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "Loans and visitors" }).getAttribute("href")).toBe(
      "/exhibitions",
    );
  });

  it("saves the whole exhibition with If-Match, names shown from the reply", async () => {
    const sent = server({
      [`GET /api/exhibitions/${EX}`]: [200, VIEW],
      [`PUT /api/exhibitions/${EX}`]: [200, { ...VIEW, version: 5 }],
    });
    const user = userEvent.setup();
    renderAt(`/exhibitions/${EX}`);
    expect(await screen.findByRole("group", { name: "Invented lantern" })).toBeTruthy();
    expect(screen.getByText(/Invented lantern in Invented second show \(EX-2\)/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Invented Curator" })).toBeTruthy();
    const [position] = screen.getAllByRole("textbox", { name: "Position" });
    if (position === undefined) throw new Error("no position box");
    await user.type(position, "Top shelf");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v4"');
    expect(put?.body).toEqual({
      exhibition: {
        number: "EX-1",
        title: VIEW.exhibition.title,
        type: "temporary",
        status: "installed",
        opensOn: "2026-03-01",
        closesOn: "2026-06-30",
        curatorIds: [CURATOR],
        objects: [{ recordId: LANTERN, section: "Depot", case: "Case 3", position: "Top shelf" }],
      },
    });
  });

  it("installs a planned exhibition with a place chosen, sending its version (T-154c)", async () => {
    const planned = {
      ...VIEW,
      exhibition: {
        ...VIEW.exhibition,
        status: "planned",
        locationId: "55555555-5555-4555-8555-555555555555",
      },
    };
    const sent = server({
      [`GET /api/exhibitions/${EX}`]: [200, planned],
      [`POST /api/exhibitions/${EX}/install`]: [
        200,
        {
          view: {
            ...planned,
            version: 5,
            exhibition: { ...planned.exhibition, status: "installed" },
          },
          moved: [{ recordId: LANTERN }],
          left: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/exhibitions/${EX}`);
    await user.click(
      await screen.findByRole("button", { name: "Install: move the objects there" }),
    );
    expect(await screen.findByText("Installed: 1 object moved.")).toBeTruthy();
    const post = sent.find((s) => s.path === `/api/exhibitions/${EX}/install`);
    expect(post?.headers["if-match"]).toBe('"v4"');
    expect(
      await screen.findByRole("button", { name: "Close: move the objects back" }),
    ).toBeTruthy();
  });

  it("answers a missing exhibition plainly, and never asks for an address that isn't an ID", async () => {
    const sent = server();
    renderAt("/exhibitions/not-an-id");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Exhibition not found" }),
    ).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/exhibitions/"))).toBe(false);
  });

  it("shows an object's exhibition history on its record page", async () => {
    const { RecordExhibitions } = await import("./Exhibitions");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { render } = await import("@testing-library/react");
    const { MemoryRouter } = await import("react-router");
    fakeServer({ [`GET /api/records/${LANTERN}/exhibitions`]: [200, { exhibitions: [VIEW] }] });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <RecordExhibitions recordId={LANTERN} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Exhibition history" })).toBeTruthy();
    expect(screen.getByText(/2026-03-01 to 2026-06-30 · Depot, Case 3/)).toBeTruthy();
  });
});

describe("exhibitionBody", () => {
  it("leaves empty boxes out and trims what is filled in", () => {
    expect(
      exhibitionBody(
        {
          number: " EX-3 ",
          title: "Invented",
          type: "permanent",
          status: "planned",
          venue: " ",
          gallery: "",
          opensOn: "",
          closesOn: "",
          onlineExhibit: "",
          notes: "",
          locationId: "",
        },
        [],
        [
          {
            recordId: LANTERN,
            section: "",
            case: " Case 1 ",
            position: "",
            onDisplayFrom: "",
            onDisplayUntil: "",
            note: "",
          },
        ],
      ),
    ).toEqual({
      number: "EX-3",
      title: "Invented",
      type: "permanent",
      status: "planned",
      curatorIds: [],
      objects: [{ recordId: LANTERN, case: "Case 1" }],
    });
  });
});

describe("an exhibition's form (S-1980, S-1981)", () => {
  const PLACE = "55555555-5555-4555-8555-555555555555";
  const planned = {
    ...VIEW,
    exhibition: { ...VIEW.exhibition, status: "planned", locationId: PLACE },
  };

  it("moves nothing while something typed isn't saved, and keeps it", async () => {
    const sent = server({ [`GET /api/exhibitions/${EX}`]: [200, planned] });
    const user = userEvent.setup();
    renderAt(`/exhibitions/${EX}`);
    const notes = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Notes" });
    await user.type(notes, "Lights at 50 lux");
    await user.click(screen.getByRole("button", { name: "Install: move the objects there" }));
    expect(await screen.findByText(/Save your changes first/)).toBeTruthy();
    expect(notes.value).toBe("Lights at 50 lux");
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("takes a newer version while untouched, and never saves over one once changed", async () => {
    let now = VIEW;
    const sent = server({
      [`GET /api/exhibitions/${EX}`]: () => [200, now],
      [`PUT /api/exhibitions/${EX}`]: [412, { error: "version_conflict" }],
    });
    const user = userEvent.setup();
    renderAt(`/exhibitions/${EX}`);
    await screen.findByRole("textbox", { name: "Notes" });
    // Someone else saves; the person looks at the list and comes back.
    now = { ...VIEW, version: 5, exhibition: { ...VIEW.exhibition, title: "Theirs" } };
    await user.click(screen.getByRole("link", { name: /Back to exhibitions/ }));
    await user.click(await screen.findByRole("link", { name: VIEW.exhibition.title }));
    const title = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Title/ });
    await waitFor(() => {
      expect(title.value).toBe("Theirs");
    });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v5"');
    expect(put?.body).toMatchObject({ exhibition: { title: "Theirs" } });
  });

  it("says the server couldn't be reached, not that there is no such exhibition", async () => {
    server({ [`GET /api/exhibitions/${EX}`]: [429, { error: "rate_limited" }] });
    renderAt(`/exhibitions/${EX}`);
    expect(await screen.findByText(/Too many tries/)).toBeTruthy();
    expect(screen.queryByText(/There is no such exhibition/)).toBeNull();
  });
});
