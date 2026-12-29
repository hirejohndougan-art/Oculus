// @vitest-environment jsdom
// "Position on a map" on a record's screen (S-493 part a, D-637): the typed
// latitude and longitude checked before sending, the precision sent with
// them, taking the position off, and a read-only view for someone who may
// not change it. Every record and place is invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { PositionPanel } from "./PositionPanel";

const RECORD = "00000000-0000-4000-8000-0000000000b7";
const PATH = `/api/records/${RECORD}/position`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <PositionPanel siteId={SITE_1} recordId={RECORD} />
    </QueryClientProvider>,
  );
}

const at = (precision: string) => ({
  latitude: 29.46,
  longitude: -95.05,
  precision,
  setBy: "00000000-0000-4000-8000-000000000001",
  setAt: "2026-12-22T12:00:00.000Z",
});

describe("PositionPanel", () => {
  it("sends a typed position with its precision, and takes it off", async () => {
    let position: unknown = null;
    const sent = fakeServer({
      [`GET ${PATH}`]: () => [200, { recordId: RECORD, position, canChange: true }],
      [`PUT ${PATH}`]: (s) => {
        const body = s.body as { position: { precision: string } | null };
        position = body.position === null ? null : at(body.position.precision);
        return [200, { recordId: RECORD, position, canChange: true }];
      },
    });
    show();
    expect(await screen.findByText("No position yet.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /Latitude/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Type the coordinates" }));
    const save = screen.getByRole("button", { name: "Save the position" });
    await userEvent.type(screen.getByRole("textbox", { name: /Latitude/ }), "129.5");
    expect(screen.getByText("Write a latitude from −90 to 90, such as 29.46.")).toBeTruthy();
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    await userEvent.clear(screen.getByRole("textbox", { name: /Latitude/ }));
    await userEvent.type(screen.getByRole("textbox", { name: /Latitude/ }), "29.46");
    await userEvent.type(screen.getByRole("textbox", { name: /Longitude/ }), "-95.05");
    await userEvent.click(save);
    expect(await screen.findByText("Position saved.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      position: { latitude: 29.46, longitude: -95.05, precision: "exact" },
    });
    expect(await screen.findByText("At 29.46, -95.05 (shown exactly).")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Take the position off" }));
    expect(await screen.findByText("Position taken off.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").at(-1)?.body).toEqual({ position: null });
  });

  it("only shows the position to someone who may not change it", async () => {
    fakeServer({
      [`GET ${PATH}`]: [200, { recordId: RECORD, position: at("blurred"), canChange: false }],
    });
    show();
    expect(
      await screen.findByText("At 29.46, -95.05 (blurred to about a kilometre)."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save the position" })).toBeNull();
  });

  it("keeps what was typed, and says why, when saving and reading again fail (S-1731)", async () => {
    let up = true;
    fakeServer({
      [`GET ${PATH}`]: () =>
        up
          ? [200, { recordId: RECORD, position: null, canChange: true }]
          : [401, { error: "unauthenticated" }],
      [`PUT ${PATH}`]: () => {
        up = false;
        return [401, { error: "unauthenticated" }];
      },
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Type the coordinates" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Latitude/ }), "29.46");
    await userEvent.type(screen.getByRole("textbox", { name: /Longitude/ }), "-95.05");
    await userEvent.click(screen.getByRole("button", { name: "Save the position" }));
    expect(await screen.findByText(/sign-in has ended/)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Latitude/ }).value).toBe("29.46");
  });
});
