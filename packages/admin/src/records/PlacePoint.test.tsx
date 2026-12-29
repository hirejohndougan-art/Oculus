// @vitest-environment jsdom
// A place's point picked on a map (T-210i): the map other records have fills
// in the place's own latitude and longitude, which can still be typed; how
// sure the point is, is asked beside it when the template has the field, and
// once only; without the field the form says the point shows as approximate;
// both are saved with the record, a new one's too. Every place is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { A1, CATALOGER, READER, RECORD_ID, recordReply } from "./records.fixtures";

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const TILES = {
  template: "https://tiles.example.org/{z}/{x}/{y}.png",
  attribution: "© Invented Maps",
  maxZoom: 18,
};
const CERTAINTY = {
  key: "location_certainty",
  label: "How sure the map position is",
  kind: "list",
  required: false,
  repeatable: false,
  visibility: "staff",
  inherited: false,
  options: [
    { value: "exact", label: "Exact" },
    { value: "approximate", label: "Approximate" },
    { value: "area", label: "An area" },
  ],
};
const STORY = {
  key: "story",
  label: "Story",
  kind: "text",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
};
const APPROXIMATE = /^Public maps show this point as approximate/;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function server(
  options: {
    readonly sure?: boolean;
    readonly numbers?: boolean;
    readonly can?: typeof CATALOGER;
    readonly fields?: Record<string, unknown>;
    readonly tiles?: object | null;
    readonly extra?: Record<string, Reply>;
  } = {},
) {
  const template = {
    key: "t-place",
    label: "Invented place",
    appliesTo: ["place"],
    fields: [
      STORY,
      ...(options.sure === false ? [] : [CERTAINTY]),
      ...(options.numbers === true
        ? ["latitude", "longitude"].map((key) => ({
            ...STORY,
            key,
            label: `Own ${key}`,
            kind: "number",
          }))
        : []),
    ],
  };
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/record-types": [200, { recordTypes: [] }],
    "GET /api/templates": [200, { templates: [{ key: "t-place", version: 1, template }] }],
    [`GET ${API}`]: [
      200,
      recordReply({
        can: options.can ?? CATALOGER,
        record: {
          kind: "place",
          title: "Invented landing",
          templateKey: "t-place",
          coordinates: { lat: 29.46, lng: -95.05 },
          fields: options.fields ?? { story: "A landing." },
        },
      }),
    ],
    [`PUT ${API}`]: [200, { version: 4 }],
    "POST /api/records/check": [200, { issues: [] }],
    "GET /api/place-map": [200, { tiles: options.tiles === undefined ? TILES : options.tiles }],
    ...options.extra,
  });
}
const opened = () => screen.findByRole("heading", { level: 1, name: "Invented landing" });
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });
const map = () => screen.findByRole("application", { name: "Map to pick the position on" });
const images = () => [...document.querySelectorAll<HTMLImageElement>("img[referrerpolicy]")];
const line = (name: string | RegExp) => screen.getByRole("group", { name });
const openPoint = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Edit Coordinates" }));
};

describe("a place's point on a map", () => {
  it("is filled in by a click and saved with the record, how sure it is beside it", async () => {
    const sent = server();
    renderAt(PATH, { lines: true });
    await opened();
    // Not the panel other records have: a place's point is its own.
    expect(screen.queryByRole("region", { name: "Position on a map" })).toBeNull();
    await openPoint();
    expect(images()).toEqual([]);
    expect(sent.some((s) => s.path.startsWith("/api/place-map"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    const picker = await map();
    // Opens close up on the point it has.
    expect(images()[0]?.src).toMatch(/^https:\/\/tiles\.example\.org\/16\//);
    expect(screen.getByTestId("position-marker").style.transform).toBe("translate(320px, 180px)");
    fireEvent.click(picker, { clientX: 420, clientY: 80, detail: 1 });
    const lat = Number(box(/^Latitude/).value);
    const lng = Number(box(/^Longitude/).value);
    expect(lat).toBeGreaterThan(29.46);
    expect(lng).toBeGreaterThan(-95.05);
    expect(screen.getByText(/^Picked .* Save the record to keep it\.$/)).toBeTruthy();
    expect(screen.queryByText(APPROXIMATE)).toBeNull();
    // Asked once: beside the point, and not as a field of its own below.
    await userEvent.click(screen.getByRole("button", { name: /How sure the map position is/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Exact" }));
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
      record: {
        coordinates: { lat, lng },
        fields: { story: "A landing.", location_certainty: "exact" },
      },
    });
  });

  it("works from the keyboard, and follows a typed point", async () => {
    server();
    renderAt(PATH, { lines: true });
    await opened();
    await openPoint();
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    const picker = await map();
    picker.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(Number(box(/^Longitude/).value)).toBeGreaterThan(-95.05);
    expect(Number(box(/^Latitude/).value)).toBeLessThan(29.46);
    // Enter picks; it doesn't save the form the map is in.
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
    await userEvent.clear(box(/^Latitude/));
    await userEvent.type(box(/^Latitude/), "-33.5");
    expect(screen.getByTestId("position-marker").style.transform).toBe("translate(320px, 180px)");
  });

  it("goes back to what is saved with Cancel, point and certainty both", async () => {
    server({ fields: { story: "A landing.", location_certainty: "area" } });
    renderAt(PATH, { lines: true });
    await opened();
    expect(within(line(/^How sure the map position is/)).getByText("An area")).toBeTruthy();
    const own = { name: /^Edit How sure the map position is/ };
    expect(screen.getByRole("button", own)).toBeTruthy();
    await openPoint();
    // Its own line is away while it is asked beside the point.
    expect(screen.queryByRole("button", own)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    fireEvent.click(await map(), { clientX: 10, clientY: 10, detail: 1 });
    await userEvent.click(screen.getByRole("button", { name: /How sure the map position is/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Exact" }));
    await userEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    expect(within(line("Coordinates")).getByText("29.46, -95.05")).toBeTruthy();
    expect(within(line(/^How sure the map position is/)).getByText("An area")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("fills a form's own latitude and longitude numbers too, and Cancel puts them back", async () => {
    const sent = server({ numbers: true });
    renderAt(PATH, { lines: true });
    await opened();
    const pick = async () => {
      await openPoint();
      await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
      fireEvent.click(await map(), { clientX: 420, clientY: 80, detail: 1 });
    };
    await pick();
    const lat = Number(box(/^Latitude/).value);
    const lng = Number(box(/^Longitude/).value);
    expect(within(line("Own latitude")).getByText(String(lat))).toBeTruthy();
    // Nothing was saved for these or for how sure it is: Cancel empties them again.
    await userEvent.click(screen.getByRole("button", { name: /How sure the map position is/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Exact" }));
    await userEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    expect(screen.queryByRole("group", { name: "Own latitude" })).toBeNull();
    expect(screen.queryByRole("group", { name: /^How sure the map position is/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
      record: { coordinates: { lat, lng }, fields: { latitude: lat, longitude: lng } },
    });
  });

  it("says the point shows as approximate when the form has no field for it", async () => {
    server({ sure: false });
    renderAt(PATH, { lines: true });
    await opened();
    expect(screen.queryByText(APPROXIMATE)).toBeNull();
    await openPoint();
    expect(screen.getByText(APPROXIMATE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /How sure the map position is/ })).toBeNull();
  });

  it("takes away the problem with a typed point once one is picked", async () => {
    server({
      extra: {
        "POST /api/records/check": [
          200,
          {
            issues: [
              {
                path: ["coordinates", "lat"],
                code: "out_of_range",
                message: "Latitude must be -90 to 90.",
              },
            ],
          },
        ],
      },
    });
    renderAt(PATH, { lines: true });
    await opened();
    await openPoint();
    await userEvent.clear(box(/^Latitude/));
    await userEvent.type(box(/^Latitude/), "95");
    await userEvent.tab();
    expect(await screen.findByText("Latitude must be -90 to 90.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    fireEvent.click(await map(), { clientX: 320, clientY: 180, detail: 1 });
    expect(screen.queryByText("Latitude must be -90 to 90.")).toBeNull();
  });

  it("says when maps are off, and typing still works", async () => {
    server({ tiles: null });
    renderAt(PATH, { lines: true });
    await opened();
    await openPoint();
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    expect(await screen.findByText(/^Maps are turned off in System settings/)).toBeTruthy();
    expect(box(/^Latitude/).readOnly).toBe(false);
  });

  it("offers no map to someone who may only read, with every field open too", async () => {
    server({ can: READER, fields: { location_certainty: "area" } });
    renderAt(PATH);
    await opened();
    expect(box(/^Latitude/).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Pick on a map" })).toBeNull();
    expect(screen.getByText("How sure the map position is")).toBeTruthy();
  });

  it("is there for a new place too, and asked once with every field open", async () => {
    const sent = server({
      extra: {
        "GET /api/working-site": [200, { createKinds: ["place"], roles: [] }],
        "POST /api/records": [201, { id: RECORD_ID, version: 1 }],
      },
    });
    renderAt(`/sites/${SITE_1}/records/new?kind=place`);
    await userEvent.click(await screen.findByRole("button", { name: "Start cataloging" }));
    await userEvent.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented ford");
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    // Nothing known yet: the whole world.
    fireEvent.click(await map(), { clientX: 320, clientY: 180, detail: 1 });
    expect(images()[0]?.src).toContain("/2/");
    expect(screen.getAllByRole("button", { name: /How sure the map position is/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path === "/api/records")).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST" && s.path === "/api/records")?.body).toMatchObject({
      record: { kind: "place", coordinates: { lat: 19.97, lng: 0 } },
    });
  });
});
