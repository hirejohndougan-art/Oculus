// @vitest-environment jsdom
// What turns slides by themselves (S-2510), run as a page's own script would be.
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SLIDES_SCRIPT } from "./slides-script.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Three slides, each 100 wide, in a box that scrolls. */
function start(calm = false) {
  vi.useFakeTimers();
  const slide = '<div class="bpb-carousel__slide"></div>';
  document.body.innerHTML = `<div data-turns="5"><button class="bpb-carousel__pause" hidden data-pause="Pause" data-play="Play">Pause</button><div class="bpb-carousel__viewport">${slide.repeat(3)}</div></div>`;
  vi.stubGlobal("matchMedia", () => ({ matches: calm, addEventListener: () => undefined }));
  const view = document.querySelector<HTMLElement>(".bpb-carousel__viewport");
  const button = document.querySelector<HTMLButtonElement>("button");
  if (view === null || button === null) throw new Error("no slides");
  let at = 0;
  view.getBoundingClientRect = () => ({ left: 0 }) as DOMRect;
  view.scrollBy = ((to: ScrollToOptions) => {
    at += to.left ?? 0;
  }) as typeof view.scrollBy;
  document.querySelectorAll(".bpb-carousel__slide").forEach((s, i) => {
    s.getBoundingClientRect = () => ({ left: i * 100 - at }) as DOMRect;
  });
  runInThisContext(SLIDES_SCRIPT);
  return { view, button, at: () => at };
}

describe("slides that turn by themselves (S-2510)", () => {
  it("go round, and back to the first", () => {
    const s = start();
    expect([s.at(), s.button.hidden, s.button.textContent]).toEqual([0, false, "Pause"]);
    vi.advanceTimersByTime(5000);
    expect(s.at()).toBe(100);
    vi.advanceTimersByTime(10_000);
    expect(s.at()).toBe(0);
  });

  it("stop when paused, and wait while pointed at or used", () => {
    const s = start();
    s.view.dispatchEvent(new Event("mouseenter"));
    vi.advanceTimersByTime(60_000);
    expect(s.at()).toBe(0);
    s.view.dispatchEvent(new Event("mouseleave"));
    s.view.dispatchEvent(new Event("focusin"));
    vi.advanceTimersByTime(60_000);
    expect(s.at()).toBe(0);
    s.view.dispatchEvent(new Event("focusout"));
    s.button.click();
    expect(s.button.textContent).toBe("Play");
    vi.advanceTimersByTime(60_000);
    expect(s.at()).toBe(0);
    s.button.click();
    vi.advanceTimersByTime(5000);
    expect(s.at()).toBe(100);
  });

  it("stay still for someone who asked for less motion, until they press Play", () => {
    const s = start(true);
    expect(s.button.textContent).toBe("Play");
    vi.advanceTimersByTime(60_000);
    expect(s.at()).toBe(0);
    s.button.click();
    vi.advanceTimersByTime(5000);
    expect(s.at()).toBe(100);
  });
});
