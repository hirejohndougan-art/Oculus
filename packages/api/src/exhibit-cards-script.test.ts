// @vitest-environment jsdom
// What fades a page's exhibit cards (S-1320), run as a page's own script would be.
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CARDS_SCRIPT } from "./exhibit-cards-script.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what fades exhibits' cards (S-1320)", () => {
  /** Three cards in a document, the first with two photos, with a clock of its own. */
  function start(calm = false) {
    vi.useFakeTimers();
    const card = (n: number, photos = 1) =>
      `<li class="xcards-item"><a href="/${String(n)}"><span class="xcard-photos">${Array.from({ length: photos }, (_, i) => `<img src="/${String(n)}-${String(i)}.jpg">`).join("")}</span></a></li>`;
    document.body.innerHTML = `<section class="xcards" data-xcards="5"><ul class="xcards-list">${card(0, 2)}${card(1)}${card(2)}</ul><div class="xcards-bar" hidden><button class="xcards-dot"></button><button class="xcards-dot"></button><button class="xcards-dot"></button><button class="xcards-play" data-pause="Pause" data-play="Play">Pause</button></div></section>`;
    vi.stubGlobal("matchMedia", () => ({ matches: calm, addEventListener: () => undefined }));
    runInThisContext(CARDS_SCRIPT);
    const all = <T extends Element>(s: string) => [...document.querySelectorAll<T>(s)];
    return {
      shown: () =>
        all(".xcards-item")
          .map((i) => i.classList.contains("is-on"))
          .indexOf(true),
      photo: () =>
        all(".xcards-item:first-child img")
          .map((i) => i.classList.contains("is-on"))
          .indexOf(true),
      hidden: () => all<HTMLElement>(".xcards-item").map((i) => (i as { inert?: boolean }).inert),
      dots: all<HTMLButtonElement>(".xcards-dot"),
      play: all<HTMLButtonElement>(".xcards-play")[0],
      bar: all<HTMLElement>(".xcards-bar")[0],
      list: all<HTMLElement>(".xcards-list")[0],
    };
  }

  it("goes round, the next photo each time, and only the one seen can be reached", () => {
    const s = start();
    expect([s.shown(), s.photo(), s.bar?.hidden]).toEqual([0, 0, false]);
    expect(s.hidden()).toEqual([false, true, true]);
    vi.advanceTimersByTime(5000);
    expect(s.shown()).toBe(1);
    expect(s.hidden()).toEqual([true, false, true]);
    vi.advanceTimersByTime(10_000);
    expect([s.shown(), s.photo()]).toEqual([0, 1]);
  });

  it("asks for a photo only as its turn comes, and again when the server is busy", () => {
    const s = start();
    const asked = () => [...document.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(asked()).toEqual(["/0-0.jpg", null, null, null]);
    vi.advanceTimersByTime(1500);
    expect(asked()).toEqual(["/0-0.jpg", null, "/1-0.jpg", null]);
    // One chosen is asked for at once.
    s.dots[2]?.click();
    expect(asked()).toEqual(["/0-0.jpg", null, "/1-0.jpg", "/2-0.jpg"]);
    const [first] = document.querySelectorAll("img");
    let again = 0;
    Object.defineProperty(first, "src", {
      set: () => {
        again += 1;
        first?.dispatchEvent(new Event("error"));
      },
    });
    first?.dispatchEvent(new Event("error"));
    vi.advanceTimersByTime(20_000);
    expect(again).toBe(2);
  });

  it("stops when paused, pointed at or in use, and never starts by itself for less motion", () => {
    const s = start();
    s.play?.click();
    expect(s.play?.textContent).toBe("Play");
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(0);
    s.dots[2]?.click();
    expect(s.shown()).toBe(2);
    expect(s.dots[2]?.getAttribute("aria-current")).toBe("true");
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(2);
    s.play?.click();
    s.list?.dispatchEvent(new Event("mouseenter"));
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(2);
    s.list?.dispatchEvent(new Event("mouseleave"));
    vi.advanceTimersByTime(5000);
    expect(s.shown()).toBe(0);
    const calm = start(true);
    vi.advanceTimersByTime(60_000);
    expect([calm.shown(), calm.play?.textContent]).toEqual([0, "Play"]);
  });
});
