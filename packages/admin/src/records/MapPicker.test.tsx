// @vitest-environment jsdom
// Picking a record's position on a map (S-493b part 2, D-640): nothing is
// asked of the map's provider until the map is opened; a click, the middle
// button or Enter fills in the two fields, and only saving sends them; the
// map opens on the point, else the linked place; dragging picks nothing;
// maps turned off say so. Every record and place is invented.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { PositionPanel } from "./PositionPanel";

const RECORD = "00000000-0000-4000-8000-0000000000b8";
const OTHER = "00000000-0000-4000-8000-0000000000b9";
const path = (id: string) => `/api/records/${id}/position`;
const TILES = {
  template: "https://tiles.example.org/{z}/{x}/{y}.png",
  attribution: "© Invented Maps",
  attributionUrl: "https://tiles.example.org/credit",
  maxZoom: 18,
};
const PLACE = { latitude: 29.46, longitude: -95.05 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(ids: readonly string[] = [RECORD]) {
  const client = makeQueryClient();
  return render(
    <QueryClientProvider client={client}>
      {ids.map((id) => (
        <div key={id} data-testid={id}>
          <PositionPanel siteId={SITE_1} recordId={id} />
        </div>
      ))}
    </QueryClientProvider>,
  );
}

const at = (latitude: number, longitude: number) => ({
  latitude,
  longitude,
  precision: "exact",
  setBy: "00000000-0000-4000-8000-000000000001",
  setAt: "2026-12-22T12:00:00.000Z",
});
const unset = [200, { recordId: RECORD, position: null, canChange: true }] as const;
const latitude = () => screen.getByRole<HTMLInputElement>("textbox", { name: /Latitude/ });
const longitude = () => screen.getByRole<HTMLInputElement>("textbox", { name: /Longitude/ });
const open = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Pick on a map" }));
  return screen.findByRole("application", { name: "Map to pick the position on" });
};
const images = () => [...document.querySelectorAll("img")];

describe("picking a position on a map", () => {
  it("opens on the linked place, and a click fills in the fields that saving sends", async () => {
    let position: unknown = null;
    const sent = fakeServer({
      [`GET ${path(RECORD)}`]: () => [200, { recordId: RECORD, position, canChange: true }],
      [`GET ${path(RECORD)}/map`]: [200, { tiles: TILES, linkedPlace: PLACE }],
      [`PUT ${path(RECORD)}`]: (s) => {
        const body = s.body as { position: { latitude: number; longitude: number } };
        position = at(body.position.latitude, body.position.longitude);
        return [200, { recordId: RECORD, position, canChange: true }];
      },
    });
    show();
    await screen.findByText("No position yet.");
    // Nothing of the provider's before the map is opened.
    expect(images()).toEqual([]);
    expect(sent.some((s) => s.path.endsWith("/map"))).toBe(false);
    const map = await open();
    expect(images().length).toBeGreaterThan(0);
    for (const image of images()) {
      expect(image.src).toMatch(/^https:\/\/tiles\.example\.org\/13\/\d+\/\d+\.png$/);
      // The admin's page sends no referrer; tile providers ask for the origin.
      expect(image.getAttribute("referrerpolicy")).toBe("strict-origin");
      expect(image.alt).toBe("");
    }
    expect(screen.getByRole("link", { name: "© Invented Maps" }).getAttribute("href")).toBe(
      TILES.attributionUrl,
    );
    expect(screen.queryByTestId("position-marker")).toBeNull();

    // The map is 640 × 360 until measured, and jsdom puts it at 0, 0.
    fireEvent.click(map, { clientX: 320, clientY: 180, detail: 1 });
    expect(Number(latitude().value)).toBeCloseTo(29.46, 3);
    expect(Number(longitude().value)).toBeCloseTo(-95.05, 3);
    expect(screen.getByTestId("position-marker").style.transform).toBe("translate(320px, 180px)");
    expect(screen.getByText(/^Picked 29\.4\d*, -95\.0\d*\. Save the position/)).toBeTruthy();
    fireEvent.click(map, { clientX: 420, clientY: 80, detail: 1 });
    expect(Number(latitude().value)).toBeGreaterThan(29.46);
    expect(Number(longitude().value)).toBeGreaterThan(-95.05);
    // Picked, not saved.
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    const picked = { latitude: Number(latitude().value), longitude: Number(longitude().value) };
    await userEvent.click(screen.getByRole("button", { name: "Save the position" }));
    expect(await screen.findByText("Position saved.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      position: { ...picked, precision: "exact" },
    });
  });

  it("works from the keyboard: arrows move, + and − zoom, Enter picks the middle", async () => {
    fakeServer({
      [`GET ${path(RECORD)}`]: [
        200,
        { recordId: RECORD, position: at(29.46, -95.05), canChange: true },
      ],
      [`GET ${path(RECORD)}/map`]: [200, { tiles: TILES, linkedPlace: null }],
    });
    show();
    const map = await open();
    // Its own point is in the middle, close up.
    expect(screen.getByTestId("position-marker").style.transform).toBe("translate(320px, 180px)");
    expect(images()[0]?.src).toContain("/16/");
    map.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Enter}");
    expect(Number(longitude().value)).toBeGreaterThan(-95.05);
    expect(Number(latitude().value)).toBeLessThan(29.46);
    await userEvent.keyboard("+");
    expect(images()[0]?.src).toContain("/17/");
    await userEvent.keyboard("--");
    expect(images()[0]?.src).toContain("/15/");
    // The provider's closest zoom is the end of it.
    const closer = screen.getByRole("button", { name: "Zoom in" });
    for (let i = 0; i < 3; i++) await userEvent.click(closer);
    expect(images()[0]?.src).toContain("/18/");
    expect(closer.hasAttribute("disabled")).toBe(true);
  });

  it("moves with a drag without picking, and zooms with a double click", async () => {
    fakeServer({
      [`GET ${path(RECORD)}`]: unset,
      [`GET ${path(RECORD)}/map`]: [200, { tiles: TILES, linkedPlace: PLACE }],
    });
    show();
    const map = await open();
    map.setPointerCapture = vi.fn();
    const before = images().map((i) => i.style.transform);
    const press = (type: string, x: number, y: number, buttons: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons });
      Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: 1 } });
      fireEvent(map, event);
    };
    press("pointerdown", 300, 200, 1);
    press("pointermove", 340, 230, 1);
    press("pointerup", 340, 230, 0);
    fireEvent.click(map, { clientX: 340, clientY: 230, detail: 1 });
    expect(images().map((i) => i.style.transform)).not.toEqual(before);
    expect(latitude().value).toBe("");
    // The next press is a click again.
    press("pointerdown", 10, 10, 1);
    press("pointerup", 10, 10, 0);
    fireEvent.click(map, { clientX: 10, clientY: 10, detail: 1 });
    const first = latitude().value;
    expect(first).not.toBe("");
    fireEvent.click(map, { clientX: 10, clientY: 10, detail: 2 });
    fireEvent.doubleClick(map, { clientX: 10, clientY: 10 });
    expect(latitude().value).toBe(first);
    expect(images()[0]?.src).toContain("/14/");
  });

  it("follows a typed position, and opens the next record where the last was picked", async () => {
    fakeServer({
      [`GET ${path(RECORD)}`]: unset,
      [`GET ${path(OTHER)}`]: [200, { recordId: OTHER, position: null, canChange: true }],
      [`GET ${path(RECORD)}/map`]: [200, { tiles: TILES, linkedPlace: null }],
      [`GET ${path(OTHER)}/map`]: [200, { tiles: TILES, linkedPlace: null }],
    });
    show([RECORD, OTHER]);
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Pick on a map" })).toHaveLength(2);
    });
    const [first, second] = screen.getAllByRole("button", { name: "Pick on a map" });
    if (first === undefined || second === undefined) throw new Error("no buttons");
    await userEvent.click(first);
    const map = await screen.findByRole("application");
    // Nothing known: the world.
    expect(images()[0]?.src).toContain("/2/");
    const form = within(screen.getByTestId(RECORD));
    await userEvent.type(form.getByRole("textbox", { name: /Latitude/ }), "-33.5");
    await userEvent.type(form.getByRole("textbox", { name: /Longitude/ }), "151.25");
    expect(screen.getByTestId("position-marker")).toBeTruthy();
    fireEvent.click(map, { clientX: 320, clientY: 180, detail: 1 });
    await userEvent.click(form.getByRole("button", { name: "Zoom in" }));
    await userEvent.click(second);
    await waitFor(() => {
      expect(screen.getAllByRole("application")).toHaveLength(2);
    });
    expect(images().every((i) => i.src.includes("/3/"))).toBe(true);
  });

  it("says when maps are off, when pictures don't load, and when the server refuses", async () => {
    let reply: readonly [number, unknown] = [200, { tiles: null, linkedPlace: null }];
    fakeServer({
      [`GET ${path(RECORD)}`]: unset,
      [`GET ${path(RECORD)}/map`]: () => [reply[0], reply[1]],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Pick on a map" }));
    expect(await screen.findByText(/Maps are turned off in System settings/)).toBeTruthy();
    expect(images()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Close the map" }));
    expect(screen.queryByText(/Maps are turned off/)).toBeNull();

    reply = [200, { tiles: TILES, linkedPlace: null }];
    await open();
    fireEvent.error(images()[0] as HTMLElement);
    expect(screen.getByText(/The map's pictures didn't load/)).toBeTruthy();
    fireEvent.load(images()[1] as HTMLElement);
    expect(screen.queryByText(/The map's pictures didn't load/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close the map" }));

    reply = [403, { error: "forbidden" }];
    await userEvent.click(screen.getByRole("button", { name: "Pick on a map" }));
    await waitFor(() => {
      expect(screen.queryByText("Opening the map…")).toBeNull();
    });
    expect(screen.queryByRole("application")).toBeNull();
    // Typing still works.
    expect(latitude()).toBeTruthy();
  });

  it("offers no map to someone who may not change the position", async () => {
    fakeServer({
      [`GET ${path(RECORD)}`]: [
        200,
        { recordId: RECORD, position: at(29.46, -95.05), canChange: false },
      ],
    });
    show();
    expect(await screen.findByText(/^At 29\.46, -95\.05/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick on a map" })).toBeNull();
  });
});
