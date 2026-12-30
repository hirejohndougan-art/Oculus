// @vitest-environment jsdom
// The people who sign in, for each other (S-3170): found by name, site, role
// and day; one person as others see them; one's own profile and photo saved;
// and the card asking for a profile. Everyone here is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STAFF_PROFILE } from "@oculus/core/staff-profile-parts";
import { SITE_1, SITE_2, fakeServer, me } from "../testing.fixtures";
import Directory from "./Directory";
import EditProfile from "./EditProfile";
import Person from "./Person";
import SetUpCard from "./SetUpCard";
import {
  NO_FILTERS,
  SYSTEM,
  bodyOf,
  formOf,
  rolesText,
  shownPeople,
  today,
  type Colleague,
} from "./model";
import { middleSquare } from "./photo";

const { squarePhoto } = vi.hoisted(() => ({ squarePhoto: vi.fn() }));
vi.mock("./photo", async (whole) => ({ ...(await whole<object>()), squarePhoto }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  squarePhoto.mockReset();
});

const ADA = "11111111-1111-4111-8111-111111111111";
const VIC = "22222222-2222-4222-8222-222222222222";
const sites = [
  { siteId: SITE_1, name: "Map Room" },
  { siteId: SITE_2, name: "Farm" },
];
const person = (id: string, name: string, extra: Partial<Colleague> = {}): Colleague => ({
  userId: id,
  displayName: name,
  systemManager: false,
  roles: [],
  photo: null,
  ...extra,
  profile: { ...EMPTY_STAFF_PROFILE, ...extra.profile },
});
const ada = person(ADA, "Ada Zeller", {
  roles: [{ role: "cataloger", label: "Cataloger", siteId: SITE_1 }],
  profile: {
    ...EMPTY_STAFF_PROFILE,
    title: "Map keeper",
    subjects: ["Déeds"],
    phone: "555-0100",
    reach: "phone",
    days: ["mon", "tue"],
  },
});
const vic = person(VIC, "Vic Abbot", {
  roles: [{ role: "reviewer", label: "Reviewer", siteId: null }],
});
const root = person("33333333-3333-4333-8333-333333333333", "Root Moss", { systemManager: true });

function show(element: ReactNode, path: string, at: string, who: object = {}) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <Outlet context={{ me: { ...me([]), userId: ADA, systemAdmin: false, ...who } }} />
        ),
        children: [{ path, element }],
      },
    ],
    { initialEntries: [at] },
  );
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

describe("finding people", () => {
  const names = (filters: object) =>
    shownPeople([ada, vic, root], { ...NO_FILTERS, ...filters }, sites).map((p) => p.displayName);

  it("filters by words, site, role and day, and orders", () => {
    expect(names({})).toEqual(["Vic Abbot", "Root Moss", "Ada Zeller"]);
    expect(names({ order: "first" })).toEqual(["Ada Zeller", "Root Moss", "Vic Abbot"]);
    expect(names({ find: "deeds map" })).toEqual(["Ada Zeller"]);
    // A role on every site and a system manager are on each of them.
    expect(names({ site: SITE_2 })).toEqual(["Vic Abbot", "Root Moss"]);
    expect(names({ role: "reviewer", site: SITE_2 })).toEqual(["Vic Abbot"]);
    expect(names({ role: "cataloger", site: SITE_2 })).toEqual([]);
    expect(names({ role: SYSTEM })).toEqual(["Root Moss"]);
    expect(names({ day: "tue" })).toEqual(["Ada Zeller"]);
  });

  it("says their roles, and which day today is", () => {
    expect(rolesText(ada, sites)).toBe("Cataloger, Map Room");
    expect(rolesText(vic, sites)).toBe("Reviewer, every site");
    expect(rolesText(root, sites)).toBe("System manager");
    expect(today(new Date(2026, 11, 28))).toBe("mon");
    expect(today(new Date(2026, 11, 27))).toBe("sun");
  });

  it("shows everyone, and clears the filters", async () => {
    const user = userEvent.setup();
    fakeServer({
      "GET /api/staff-directory": [200, { people: [ada, vic, root], sites, truncated: false }],
    });
    show(<Directory />, "/directory", "/directory");
    expect(await screen.findByText("3 people")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ada Zeller" }).getAttribute("href")).toBe(
      `/directory/${ADA}`,
    );
    await user.type(screen.getByLabelText("Name, job or subject"), "nobody");
    expect(screen.getByText("Showing 0 of 3")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear the filters" }));
    expect(screen.getByText("3 people")).toBeTruthy();
  });
});

describe("one person", () => {
  it("shows what they wrote, and the way to change it only to themselves and system managers", async () => {
    fakeServer({ [`GET /api/staff-directory/${ADA}`]: [200, { person: ada, sites }] });
    show(<Person />, "/directory/:userId", `/directory/${ADA}`, { userId: VIC });
    expect(await screen.findByRole("heading", { name: "Ada Zeller" })).toBeTruthy();
    expect(screen.getByText("555-0100")).toBeTruthy();
    expect(screen.getByText("Mon, Tue")).toBeTruthy();
    expect(screen.queryByText("Mobile phone")).toBeNull();
    expect(screen.queryByRole("link", { name: /Edit/ })).toBeNull();
    cleanup();
    show(<Person />, "/directory/:userId", `/directory/${ADA}`, { userId: VIC, systemAdmin: true });
    const edit = await screen.findByRole("link", { name: "Edit this profile" });
    expect(edit.getAttribute("href")).toBe(`/profile/${ADA}`);
  });

  it("says so when nobody is there", async () => {
    fakeServer({ [`GET /api/staff-directory/${ADA}`]: [404, { error: "unknown_person" }] });
    show(<Person />, "/directory/:userId", `/directory/${ADA}`);
    expect(await screen.findByText("Nobody by this address works here now.")).toBeTruthy();
  });
});

describe("one's own profile", () => {
  const own = { ...ada, filled: true, version: 3 };
  const path = `/api/staff-directory/${ADA}`;

  it("goes out as it came in when nothing is typed", () => {
    expect(bodyOf(formOf(own))).toEqual({ displayName: ada.displayName, profile: ada.profile });
  });

  it("is saved with the version it was read at, the photo first", async () => {
    const user = userEvent.setup();
    squarePhoto.mockResolvedValue("c21hbGw=");
    const server = fakeServer({
      [`GET ${path}/profile`]: [200, own],
      [`PUT ${path}/photo`]: [200, { ...own, photo: ADA, version: 4 }],
      [`PUT ${path}/profile`]: [200, { ...own, photo: ADA, version: 5 }],
    });
    show(<EditProfile />, "/profile", "/profile");
    const job = await screen.findByLabelText("Job or role");
    expect(screen.queryByRole("button", { name: "Save profile" })).toBeNull();
    await user.clear(job);
    await user.type(job, "Archivist");
    await user.click(screen.getByRole("checkbox", { name: "Wed" }));
    await user.click(screen.getByRole("radio", { name: "Email" }));
    await user.upload(
      screen.getByLabelText("Choose a photo", { selector: "input" }),
      new File(["x"], "me.png", { type: "image/png" }),
    );
    expect(await screen.findByRole("slider", { name: "Bring the photo closer" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await screen.findByText("Saved.");
    const puts = server.filter((c) => c.method === "PUT");
    expect(puts.map((c) => c.path)).toEqual([`${path}/photo`, `${path}/profile`]);
    expect(puts[0]?.body).toEqual({ photo: "c21hbGw=" });
    expect(puts[1]?.headers["if-match"]).toBe('"v4"');
    expect(puts[1]?.body).toEqual({
      displayName: "Ada Zeller",
      profile: {
        ...ada.profile,
        title: "Archivist",
        reach: "email",
        days: ["mon", "tue", "wed"],
      },
    });
  });

  it("refuses a file that isn't a picture, and undoes what was typed", async () => {
    const user = userEvent.setup();
    squarePhoto.mockRejectedValue(new Error("not a picture"));
    fakeServer({ [`GET ${path}/profile`]: [200, own] });
    show(<EditProfile />, "/profile", "/profile");
    const name = await screen.findByLabelText(/^Name/);
    await user.upload(
      screen.getByLabelText("Choose a photo", { selector: "input" }),
      new File(["x"], "me.png", { type: "image/png" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("can’t be read as a picture");
    await user.type(name, "!");
    await user.click(screen.getByRole("button", { name: "Undo changes" }));
    expect((name as HTMLInputElement).value).toBe("Ada Zeller");
    expect(screen.queryByText("You have changes that aren’t saved.")).toBeNull();
  });

  it("takes a photo's middle square, closer as asked", () => {
    expect(middleSquare(800, 400, 1)).toEqual({ x: 200, y: 0, side: 400 });
    expect(middleSquare(800, 400, 2)).toEqual({ x: 300, y: 100, side: 200 });
  });
});

describe("the card asking for a profile", () => {
  it("goes away when put off, and says so to the server", async () => {
    const user = userEvent.setup();
    const server = fakeServer({ [`PUT /api/staff-directory/${ADA}/profile`]: [200, {}] });
    show(<SetUpCard userId={ADA} />, "/", "/");
    const card = screen.getByRole("region", { name: "Set up your profile" });
    expect(within(card).getByRole("link").getAttribute("href")).toBe("/profile");
    await user.click(within(card).getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("region", { name: "Set up your profile" })).toBeNull();
    await waitFor(() => {
      expect(server[0]?.body).toEqual({ later: true });
    });
    expect(server[0]?.headers["if-none-match"]).toBe("*");
  });
});
