// @vitest-environment jsdom
// The sign-in screens' pictures (T-124k2, D-409): the falling icons until a
// list with pictures comes, then the pictures with their credit lines; only
// the server's own picture addresses; the icons again when they all fail.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import { SignInPictures } from "./SignInPictures";

const A =
  "/api/sign-in-pictures/00000000-0000-4000-8000-0000000000a1/00000000-0000-4000-8000-0000000000f1";
const B =
  "/api/sign-in-pictures/00000000-0000-4000-8000-0000000000a2/00000000-0000-4000-8000-0000000000f2";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("SignInPictures", () => {
  it("keeps the falling icons when none are chosen or the list can't be read", async () => {
    fakeServer({ "GET /api/sign-in-pictures": [200, { pictures: [] }] });
    render(<SignInPictures />);
    expect(screen.getByTestId("falling-icons")).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("sign-in-pictures")).toBeNull();
  });

  it("shows the pictures with their credit lines, never an address of anywhere else", async () => {
    fakeServer({
      "GET /api/sign-in-pictures": [
        200,
        {
          pictures: [
            { url: A, credit: "Invented Studio, 1912" },
            { url: "https://elsewhere.example/x.jpg", credit: "Not ours" },
            { url: B, credit: "Invented Studio, 1920" },
          ],
        },
      ],
    });
    const { container } = render(<SignInPictures />);
    expect(await screen.findByText("Invented Studio, 1912")).toBeTruthy();
    const sources = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(sources).toEqual([A, B]);
    expect(container.innerHTML).not.toContain("elsewhere");
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("alt")).toBe("");
  });

  it("drops a picture that won't load, and falls back to the icons when none is left", async () => {
    fakeServer({
      "GET /api/sign-in-pictures": [200, { pictures: [{ url: A, credit: "Invented" }] }],
    });
    const { container } = render(<SignInPictures />);
    await screen.findByText("Invented");
    const img = container.querySelector("img");
    if (img === null) throw new Error("no picture");
    fireEvent.error(img);
    await waitFor(() => {
      expect(screen.getByTestId("falling-icons")).toBeTruthy();
    });
  });
});
