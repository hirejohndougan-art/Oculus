// @vitest-environment jsdom
// A place's point picked on a map in its record's form (T-210i): the two
// boxes, and a template's own latitude and longitude, take the picked point;
// it is saved with the record; how sure the point is stands beside the map,
// once; without that question the form says how public maps show the point.
// A place that isn't saved yet has the map too. Everything is invented.
import { PLACE_CERTAINTY_KEY as CORE_KEY } from "@oculus/core";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { PLACE_CERTAINTY_KEY, type FieldDefinition } from "./model";
import { A1, RECORD_ID, TYPES_REPLY, recordReply } from "./records.fixtures";

const API = `/api/records/${RECORD_ID}`;
const TILES = {
  template: "https://tiles.example.org/{z}/{x}/{y}.png",
  attribution: "© Invented Maps",
  maxZoom: 18,
};
const TOWN = { latitude: 29.46, longitude: -95.05 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const field = (key: string, label: string, kind: string, more = {}): FieldDefinition =>
  ({
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
    ...more,
  }) as FieldDefinition;
const CERTAINTY = field("location_certainty", "How sure the map position is", "list", {
  options: [
    { value: "exact", label: "Exact" },
    { value: "approximate", label: "Approximate" },
  ],
});
const NUMBERS = [
  field("latitude", "Own latitude", "number"),
  field("longitude", "Own longitude", "number"),
];

function open(at: string, fields: readonly FieldDefinition[], record = {}) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [
      200,
      { createKinds: ["place"], edit: true, review: true, view: true },
    ],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [
      200,
      {
        templates: [
          {
            key: "t-place",
            version: 1,
            template: { key: "t-place", label: "Invented", appliesTo: ["place"], fields },
          },
        ],
      },
    ],
    [`GET ${API}`]: [
      200,
      recordReply({
        record: {
          kind: "place",
          title: "Invented depot",
          templateKey: "t-place",
          fields: {},
          ...record,
        },
      }),
    ],
    [`GET ${API}/position/map`]: [200, { tiles: TILES, linkedPlace: TOWN }],
    "GET /api/new-place-map": [200, { tiles: TILES, linkedPlace: null }],
    "POST /api/records/check": [200, { issues: [] }],
    [`PUT ${API}`]: [200, recordReply({ record: { kind: "place", templateKey: "t-place" } })],
  });
  renderAt(at, { lines: true });
  return sent;
}
const EDIT = `/sites/${SITE_1}/records/${RECORD_ID}`;
const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });
const pick = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Pick on a map" }));
  const map = await screen.findByRole("application", { name: "Map to pick the position on" });
  fireEvent.keyDown(map, { key: "Enter" });
};

describe("a place's point on a map (T-210i)", () => {
  it("reads the same key as core", () => {
    expect(PLACE_CERTAINTY_KEY).toBe(CORE_KEY);
  });

  it("fills the boxes and the template's own numbers, saved with the record", async () => {
    const sent = open(EDIT, [CERTAINTY, ...NUMBERS]);
    await userEvent.click(await screen.findByRole("button", { name: "Add Coordinates" }));
    await screen.findByRole("button", { name: "Pick on a map" });
    // Nothing is asked of the map before it is opened; the other panel isn't a place's.
    expect(sent.some((s) => s.path.endsWith("/map"))).toBe(false);
    expect(document.querySelectorAll("img[src^='https://tiles']")).toHaveLength(0);
    await pick();
    // Enter picks the middle, which is the place it is in.
    await waitFor(() => {
      expect(Number(box("Latitude").value)).toBeCloseTo(29.46, 3);
    });
    expect(Number(box("Longitude").value)).toBeCloseTo(-95.05, 3);
    expect(screen.getByText(/^Picked .* Save the record to keep it\.$/)).toBeTruthy();

    // How sure it is stands beside the map, once.
    expect(screen.queryByText(/shows? it as approximate/)).toBeNull();
    // (getByRole refuses two.)
    await userEvent.click(screen.getByRole("button", { name: /How sure the map position is/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Exact" }));

    const lat = Number(box("Latitude").value);
    const lng = Number(box("Longitude").value);
    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(JSON.stringify(put?.body)).toContain(JSON.stringify({ lat, lng }));
    expect((put?.body as { record: { fields: unknown } }).record.fields).toEqual({
      location_certainty: "exact",
      latitude: lat,
      longitude: lng,
    });
  });

  it("puts everything picked back when it is cancelled", async () => {
    open(EDIT, [CERTAINTY, ...NUMBERS], {
      coordinates: { lat: 1, lng: 2 },
      fields: { latitude: 1, longitude: 2 },
    });
    await userEvent.click(await screen.findByRole("button", { name: /Coordinates/ }));
    await pick();
    await waitFor(() => {
      expect(Number(box("Latitude").value)).toBeCloseTo(1, 3);
    });
    const map = screen.getByRole("application");
    fireEvent.keyDown(map, { key: "ArrowRight" });
    fireEvent.keyDown(map, { key: "Enter" });
    expect(box("Longitude").value).not.toBe("2");
    await userEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    expect(screen.queryByRole("application")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });

  it("has the map on a new place, and says so when the template doesn't ask how sure", async () => {
    const sent = open(`/sites/${SITE_1}/records/new?kind=place`, []);
    await userEvent.click(await screen.findByRole("button", { name: "Start cataloging" }));
    await screen.findByRole("button", { name: "Pick on a map" });
    expect(screen.getByText(/public maps show it as approximate/)).toBeTruthy();
    await pick();
    await waitFor(() => {
      expect(box("Latitude").value).not.toBe("");
    });
    expect(sent.some((s) => s.path === "/api/new-place-map")).toBe(true);
  });
});
