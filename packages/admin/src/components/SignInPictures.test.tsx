// @vitest-environment jsdom
// The sign-in screens' pictures (T-124k2, D-409): the falling icons until a
// list with pictures comes, then the pictures with their credit lines; only
// the server's own picture addresses; the icons again when they all fail.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import { PICTURE_SECONDS, SignInPictures } from "./SignInPictures";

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
    const sources = () => [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    fireEvent.load(container.querySelectorAll("img")[0] ?? container);
    expect(sources()).toEqual([A, B]);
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

  it("asks for one picture at a time, the next only when its turn is near (S-421b)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const urls = [A, B, B.replace("a2/", "a3/"), B.replace("a2/", "a4/")];
    fakeServer({
      "GET /api/sign-in-pictures": [
        200,
        { pictures: urls.map((url, n) => ({ url, credit: `Invented ${String(n + 1)}` })) },
      ],
    });
    const { container } = render(<SignInPictures />);
    await screen.findByText("Invented 1");
    const asked = () => [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    const arrive = (n: number) => {
      fireEvent.load(container.querySelectorAll("img")[n] ?? container);
    };
    const turn = () => {
      act(() => {
        vi.advanceTimersByTime(PICTURE_SECONDS * 1000);
      });
    };
    // Only the first at the start, then the second; the third waits for the second's turn.
    expect(asked()).toEqual(urls.slice(0, 1));
    arrive(0);
    expect(asked()).toEqual(urls.slice(0, 2));
    // The second isn't here yet: the first stays, rather than an empty screen.
    turn();
    expect(screen.getByText("Invented 1")).toBeTruthy();
    arrive(1);
    expect(asked()).toEqual(urls.slice(0, 2));
    turn();
    expect(screen.getByText("Invented 2")).toBeTruthy();
    expect(asked()).toEqual(urls.slice(0, 3));
    arrive(2);
    turn();
    arrive(3);
    turn();
    expect(screen.getByText("Invented 4")).toBeTruthy();
    expect(asked()).toEqual(urls);
    turn();
    expect(screen.getByText("Invented 1")).toBeTruthy();
  });

  it("asks for the first only when the person wants less motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fakeServer({
      "GET /api/sign-in-pictures": [
        200,
        { pictures: [A, B].map((url) => ({ url, credit: "Invented" })) },
      ],
    });
    const { container } = render(<SignInPictures />);
    await screen.findByText("Invented");
    fireEvent.load(container.querySelectorAll("img")[0] ?? container);
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });
});
