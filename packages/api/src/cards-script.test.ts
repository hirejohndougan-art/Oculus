// @vitest-environment jsdom
// What makes an exhibit's cards a deck (S-3800), run as a page's own script
// would be, on the markup the page has. Every name is invented.
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawBlueprint } from "@oculus/core/blueprint";
import { CARDS_SCRIPT } from "./cards-script.js";

type Site = Parameters<typeof drawBlueprint>[1];
const site = {
  editor: false,
  link: () => "/",
  picture: () => ({ src: "/a.png" }),
  richText: () => "<p>Its story.</p>",
  words: {
    slideOf: (n: string, total: string) => `${n} of ${total}`,
    picture: "Picture",
    newTab: "",
  },
} as unknown as Site;

const markup = (names: readonly string[], id = "deck") =>
  drawBlueprint(
    [
      {
        id,
        elType: "widget",
        widgetType: "story-cards",
        settings: {
          cards: names.map((title) => ({ _id: title, title, image: { mediaId: "x" } })),
        },
      },
    ] as unknown as Parameters<typeof drawBlueprint>[0],
    site,
  );

let listeners: [string, EventListenerOrEventListenerObject][] = [];
beforeEach(() => {
  listeners = [];
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation(
    (type: string, work: EventListenerOrEventListenerObject) => {
      listeners.push([type, work]);
      add(type, work);
    },
  );
  history.replaceState(null, "", "/story");
});
afterEach(() => {
  for (const [type, work] of listeners) document.removeEventListener(type, work);
  vi.restoreAllMocks();
});

function start(names = ["a", "b", "c"]) {
  document.body.innerHTML = `<main id="main" tabindex="-1">${markup(names)}</main>`;
  runInThisContext(CARDS_SCRIPT);
  const one = (selector: string) => {
    const found = document.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(selector);
    return found;
  };
  const cards = [...document.querySelectorAll<HTMLElement>(".bpb-cards__card")];
  return {
    one,
    cards,
    box: one(".bpb-cards"),
    track: one(".bpb-cards__track"),
    /** The one that shows, and that only it can be reached. */
    shown: () => {
      const on = cards.filter((c) => c.classList.contains("is-on"));
      expect(on).toHaveLength(1);
      expect(cards.filter((c) => !c.inert)).toEqual(on);
      return cards.findIndex((c) => on.includes(c));
    },
    press: (key: string, on: Element = document.body) =>
      on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  };
}
const pointer = (type: string, x: number, pointerType = "touch") => {
  const event = new MouseEvent(type, { clientX: x, bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    isPrimary: { value: true },
    pointerId: { value: 1 },
  });
  return event;
};

describe("cards, one at a time (S-3800)", () => {
  it("go forward and back with the sides, which aren't there at either end", () => {
    const s = start();
    const next = s.one(".bpb-cards__side--next");
    const back = s.one(".bpb-cards__side--back");
    expect([s.shown(), next.hidden, back.hidden]).toEqual([0, false, true]);
    expect(location.hash).toBe("");
    next.click();
    next.click();
    expect([s.shown(), next.hidden, back.hidden]).toEqual([2, true, false]);
    expect(s.one(".bpb-cards__count").textContent).toBe("3 of 3");
    expect(s.track.style.getPropertyValue("--bpb-at")).toBe("-2");
    back.click();
    expect(s.shown()).toBe(1);
    expect(location.hash).toBe("#card-deck-b");
  });

  it("start over from the last with the button under the card", () => {
    const s = start();
    const small = s.one(".bpb-cards__small--next");
    small.click();
    small.click();
    expect([s.shown(), small.textContent]).toEqual([2, "Start over"]);
    small.click();
    expect([s.shown(), small.textContent]).toEqual([0, "Next"]);
  });

  it("open at the card in the address", () => {
    history.replaceState(null, "", "/story#card-deck-c");
    const s = start();
    expect(s.shown()).toBe(2);
    history.replaceState(null, "", "#card-deck-a");
    window.dispatchEvent(new Event("hashchange"));
    expect(s.shown()).toBe(0);
  });

  it("follow a swipe, but not a small move, a mouse, or past the end", () => {
    const s = start();
    const swipe = (from: number, to: number, by = "touch") => {
      s.track.dispatchEvent(pointer("pointerdown", from, by));
      s.track.dispatchEvent(pointer("pointermove", to, by));
      s.track.dispatchEvent(pointer("pointerup", to, by));
    };
    swipe(300, 100);
    expect(s.shown()).toBe(1);
    swipe(300, 270);
    expect(s.shown()).toBe(1);
    swipe(300, 100, "mouse");
    expect(s.shown()).toBe(1);
    swipe(100, 300);
    swipe(100, 300);
    expect(s.shown()).toBe(0);
    expect(s.track.style.getPropertyValue("--bpb-by")).toBe("0px");
    // Where the swipe ended isn't pressed.
    const pressed = vi.fn();
    s.cards[0]?.addEventListener("click", pressed);
    s.cards[0]?.click();
    expect(pressed).not.toHaveBeenCalled();
    s.cards[0]?.click();
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("follow the arrow keys, unless something else is being used", () => {
    const s = start();
    s.press("ArrowRight");
    expect(s.shown()).toBe(1);
    s.press("ArrowLeft");
    expect(s.shown()).toBe(0);
    const field = document.body.appendChild(document.createElement("input"));
    s.press("ArrowRight", field);
    expect(s.shown()).toBe(0);
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    s.press("ArrowRight");
    expect(s.shown()).toBe(0);
  });

  it("show all of them to choose from, and go to the one chosen", () => {
    const s = start();
    const all = s.one(".bpb-cards__all");
    const picks = [...document.querySelectorAll<HTMLElement>(".bpb-cards__pick")];
    expect(picks.every((p) => p.hidden)).toBe(true);
    all.click();
    expect([all.textContent, all.getAttribute("aria-pressed")]).toEqual(["Close", "true"]);
    expect(s.cards.some((c) => c.inert)).toBe(false);
    picks[2]?.click();
    expect([s.shown(), all.textContent]).toEqual([2, "All cards"]);
    all.click();
    s.press("Escape", all);
    expect(s.shown()).toBe(2);
  });

  it("go to a card from its bar, and back to one whose photo was open last", () => {
    const s = start();
    document.querySelectorAll<HTMLElement>(".bpb-cards__bar")[1]?.click();
    expect(s.shown()).toBe(1);
    s.cards[2]
      ?.querySelector("img")
      ?.dispatchEvent(new CustomEvent("photoback", { bubbles: true }));
    expect(s.shown()).toBe(2);
  });
});
