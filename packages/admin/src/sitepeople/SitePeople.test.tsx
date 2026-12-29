// @vitest-environment jsdom
// The people a site names, in the admin (T-201, D-730): people by group with
// what shows of each, someone added with every field off until ticked, the
// order changed, someone taken off after asking, the groups named; a person
// marked from Users with their name alone; and one's own profile, hidden by
// oneself but shown again only by a manager. Everyone here is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import MarkPerson from "./MarkPerson";
import MyProfile from "./MyProfile";
import SitePeople, { moved } from "./SitePeople";
import { bodyOf, formOf, type ProfileView, type SitePeopleView } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADA = "11111111-1111-4111-8111-111111111111";
const VIC = "22222222-2222-4222-8222-222222222222";
const RITA = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";
const PATH = `/api/sites/${SITE_1}/personnel`;

const profile = (name: string, extra: object = {}) => ({
  name,
  title: "",
  biography: [],
  expertise: [],
  since: null,
  until: null,
  email: "",
  phone: "",
  website: "",
  photoMediaId: null,
  show: [],
  ...extra,
});
const person = (id: string, name: string, extra: Partial<ProfileView> = {}): ProfileView => ({
  id,
  slug: name.toLowerCase(),
  type: "volunteer",
  userId: null,
  userName: null,
  listed: true,
  profile: profile(name),
  version: 3,
  ...extra,
});
const view: SitePeopleView = {
  types: [
    { key: "archivist", name: "Archivist", plural: "Archivists" },
    { key: "volunteer", name: "Volunteer", plural: "Volunteers" },
  ],
  typesVersion: 2,
  people: [
    person(ADA, "Ada", {
      type: "archivist",
      profile: profile("Ada", { title: "Map keeper", show: ["title"] }),
    }),
    person(VIC, "Vic"),
    person(RITA, "Rita", { listed: false }),
  ],
};

function show(element: ReactNode, path = "/", at = "/") {
  const router = createMemoryRouter([{ path, element }], { initialEntries: [at] });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <main>
        <RouterProvider router={router} />
      </main>
    </QueryClientProvider>,
  );
}
const open = () => {
  show(<SitePeople />, "/sites/:siteId/people", `/sites/${SITE_1}/people`);
};
const media = { [`GET /api/sites/${SITE_1}/media`]: [200, { media: [] }] } as const;

describe("people on the site", () => {
  it("lists them by group, with what shows of each", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view] });
    open();
    const archivists = await screen.findByRole("region", { name: "Archivists" });
    expect(archivists.textContent).toContain("Ada · Map keeper");
    expect(archivists.textContent).toContain("Showing: Title or position.");
    const volunteers = screen.getByRole("region", { name: "Volunteers" });
    expect(volunteers.textContent).toContain("Hidden from the public.");
  });

  it("adds someone, each field off until it is ticked", async () => {
    const user = userEvent.setup();
    const server = fakeServer({
      [`GET ${PATH}`]: [200, view],
      [`POST ${PATH}`]: [201, person(RITA, "New")],
      ...media,
    });
    open();
    await user.click(await screen.findByRole("button", { name: "Add a person" }));
    const form = screen.getByRole("region", { name: "Add a person" });
    await user.type(within(form).getByLabelText("Name"), "Nell Invented");
    await user.type(within(form).getByLabelText("Public phone number"), "555-0100");
    await user.type(within(form).getByLabelText("Areas of work or expertise"), "Maps{enter}Glass");
    const phone = within(form).getByRole("checkbox", {
      name: "Show on the public site: Public phone number",
    });
    expect((phone as HTMLInputElement).checked).toBe(false);
    await user.click(phone);
    await user.click(within(form).getByRole("button", { name: "Save the profile" }));
    await screen.findByText("Saved Nell Invented.");
    const sent = server.find((c) => c.method === "POST");
    expect(sent?.body).toEqual({
      type: "archivist",
      listed: true,
      profile: profile("Nell Invented", {
        phone: "555-0100",
        expertise: ["Maps", "Glass"],
        show: ["phone"],
      }),
    });
  });

  it("changes the order within a group, and takes someone off only after asking", async () => {
    const user = userEvent.setup();
    const server = fakeServer({
      [`GET ${PATH}`]: [200, view],
      [`PUT ${PATH}-order`]: [200, view],
      [`DELETE ${PATH}/${VIC}`]: [200, { removed: true }],
    });
    open();
    await user.click(await screen.findByRole("button", { name: "Move Rita up" }));
    await screen.findByText("The order is saved.");
    expect(server.find((c) => c.path === `${PATH}-order`)?.body).toEqual({
      profileIds: [ADA, RITA, VIC],
    });
    await user.click(screen.getByRole("button", { name: "Remove Vic" }));
    expect(server.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Remove the profile" }));
    await screen.findByText("Removed Vic.");
    expect(server.find((c) => c.method === "DELETE")?.headers["if-match"]).toBe('"v3"');
  });

  it("names the groups, and says why when the server refuses", async () => {
    const user = userEvent.setup();
    const server = fakeServer({
      [`GET ${PATH}`]: [200, view],
      [`PUT ${PATH}-types`]: [
        422,
        { issues: [{ path: ["types"], code: "type_in_use", message: "Volunteers has people." }] },
      ],
    });
    open();
    await user.click(await screen.findByRole("button", { name: "Groups" }));
    await user.click(screen.getByRole("button", { name: "Remove Volunteer" }));
    await user.click(screen.getByRole("button", { name: "Save the groups" }));
    await screen.findByText("Volunteers has people.");
    expect(server.find((c) => c.method === "PUT")?.body).toEqual({
      types: [view.types[0]],
      expectedVersion: 2,
    });
  });
});

describe("marking someone from Users", () => {
  it("sends their name alone", async () => {
    const user = userEvent.setup();
    const server = fakeServer({
      [`GET ${PATH}`]: [200, view],
      [`POST ${PATH}`]: [201, person(RITA, "Uma")],
    });
    show(<MarkPerson userId={USER} name="Uma Invented" sites={[[SITE_1, "Invented site"]]} />);
    await user.click(await screen.findByRole("button", { name: /List them as/ }));
    await user.click(await screen.findByRole("option", { name: "Volunteer" }));
    await user.click(screen.getByRole("button", { name: "Add to the site’s people" }));
    await waitFor(() => {
      expect(server.find((c) => c.method === "POST")?.body).toEqual({
        type: "volunteer",
        userId: USER,
        profile: profile("Uma Invented"),
      });
    });
  });

  it("says so when they are there already", async () => {
    fakeServer({
      [`GET ${PATH}`]: [200, { ...view, people: [person(VIC, "Vic", { userId: USER })] }],
    });
    show(<MarkPerson userId={USER} name="Vic" sites={[[SITE_1, "Invented site"]]} />);
    await screen.findByText(/Listed on the public site as Volunteer/);
    expect(screen.queryByRole("button", { name: "Add to the site’s people" })).toBeNull();
  });
});

describe("a change someone else made meanwhile (S-1759)", () => {
  it("isn't gone over by a form opened before it", async () => {
    const user = userEvent.setup();
    let now = view;
    const server = fakeServer({
      [`GET ${PATH}`]: () => [200, now],
      [`PUT ${PATH}-order`]: [200, {}],
      [`PUT ${PATH}/${VIC}`]: [409, { error: "version_conflict" }],
      ...media,
    });
    open();
    await user.click(await screen.findByRole("button", { name: "Change Vic" }));
    // Another manager changes Vic; the list is read again when someone is moved.
    now = {
      ...view,
      people: view.people.map((p) => (p.id === VIC ? { ...p, listed: false, version: 4 } : p)),
    };
    await user.click(screen.getByRole("button", { name: /Move Rita up/ }));
    await waitFor(() => {
      expect(server.filter((c) => c.path === PATH)).toHaveLength(2);
    });
    const form = screen.getByRole("region", { name: "Change Vic" });
    await user.click(within(form).getByRole("button", { name: "Save the profile" }));
    await waitFor(() => {
      expect(server.find((c) => c.path === `${PATH}/${VIC}`)?.headers["if-match"]).toBe('"v3"');
    });
  });
});

describe("one's own profile", () => {
  const own = {
    ...person(VIC, "Vic"),
    siteId: SITE_1,
    siteName: "Invented",
    typeName: "Volunteer",
  };

  it("is saved from the version read, and can be hidden", async () => {
    const user = userEvent.setup();
    const server = fakeServer({
      "GET /api/me/profiles": [200, { profiles: [own] }],
      [`PUT /api/me/profiles/${SITE_1}`]: [200, own],
    });
    show(<MyProfile />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Show this person on the public site" }),
    );
    await user.click(screen.getByRole("button", { name: "Save the profile" }));
    await screen.findByText("Saved.");
    const sent = server.find((c) => c.method === "PUT");
    expect(sent?.body).toMatchObject({ listed: false, profile: { name: "Vic" } });
    expect(sent?.headers["if-match"]).toBe('"v3"');
    // The site's images are a manager's to choose from.
    expect(server.some((c) => c.path.endsWith("/media"))).toBe(false);
  });

  it("can't be shown again by oneself, and says when no site lists you", async () => {
    fakeServer({ "GET /api/me/profiles": [200, { profiles: [{ ...own, listed: false }] }] });
    show(<MyProfile />);
    await screen.findByText(/A site manager can show it again/);
    expect(
      screen.queryByRole("checkbox", { name: "Show this person on the public site" }),
    ).toBeNull();
    cleanup();
    fakeServer({ "GET /api/me/profiles": [200, { profiles: [] }] });
    show(<MyProfile />);
    await screen.findByText(/No site lists you/);
  });
});

describe("the form", () => {
  it("sends back what it read, and years as numbers only when they are", () => {
    const full = profile("Ada", {
      biography: ["One.", "Two."],
      expertise: ["Maps"],
      since: 2015,
      photoMediaId: ADA,
      show: ["photo"],
    });
    expect(bodyOf(formOf(full as never))).toEqual(full);
    expect(bodyOf({ ...formOf(), since: "twelve" }).since).toBe("twelve");
    expect(moved(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
  });
});
