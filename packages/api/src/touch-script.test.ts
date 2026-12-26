// @vitest-environment jsdom
/// <reference lib="dom" />
// The touch screen's script (T-207q): it asks before it goes back to the
// start, any use keeps the visitor where they are, and it never leaves a
// page it can't replace. jsdom has no modal dialogs and doesn't navigate, so
// both are stood in for here; the browser test does the rest.
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOUCH_SCRIPT } from "./touch-script.js";

const START = "/exhibits/trains/touch";
let left: string[];
let ok: boolean;
let intervals: ReturnType<typeof setInterval>[];

const box = () => document.querySelector<HTMLDialogElement>("dialog");
const isOpen = () => box()?.hasAttribute("open") === true;
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

function load(path: string, home = START): void {
  window.history.replaceState(null, "", path);
  document.body.innerHTML = `<main><button id="other">Other</button><audio></audio></main>
    <dialog id="touch-idle" data-idle="120" data-warn="30">
      <p><span data-count>30</span></p><p role="status" data-soon="Soon."></p>
      <button type="button">Keep looking</button><a data-home href="${home}">Start again</a>
    </dialog>`;
  const dialog = box();
  if (dialog === null) throw new Error("no dialog");
  dialog.showModal = () => {
    dialog.setAttribute("open", "");
  };
  dialog.close = () => {
    if (!dialog.hasAttribute("open")) return;
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new Event("close"));
  };
  // `location` can't be replaced in jsdom: the script is given one that says where it was sent.
  const run = runInThisContext(`(function (location) { ${TOUCH_SCRIPT} })`) as (
    location: unknown,
  ) => void;
  run({
    origin: window.location.origin,
    pathname: window.location.pathname,
    href: window.location.href,
    replace: (to: string) => left.push(to),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  left = [];
  ok = true;
  intervals = [];
  const set = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((run: () => void, ms: number) => {
    const timer = set(run, ms);
    intervals.push(timer);
    return timer;
  }) as typeof setInterval);
  // As the server does: a page only for a request that asks for one.
  vi.stubGlobal("fetch", (_url: string, asked?: { headers?: { accept?: string } }) =>
    Promise.resolve({ ok: ok && asked?.headers?.accept === "text/html" }),
  );
});
afterEach(() => {
  for (const timer of intervals) clearInterval(timer);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a touch screen nobody is using", () => {
  it("asks first, counts down, says so once more, then goes back to the start", async () => {
    load(`${START}/depot`);
    await pass(119);
    expect(isOpen()).toBe(false);
    await pass(1);
    expect(isOpen()).toBe(true);
    expect(document.querySelector("[data-soon]")?.textContent).toBe("");
    await pass(20);
    expect(document.querySelector("[data-count]")?.textContent).toBe("10");
    expect(document.querySelector("[data-soon]")?.textContent).toBe("Soon.");
    expect(left).toEqual([]);
    await pass(11);
    expect(left).toEqual([`${window.location.origin}${START}`]);
  });

  it("stays when someone answers, or uses the page at all", async () => {
    load(`${START}/depot`);
    await pass(100);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    await pass(100);
    expect(isOpen()).toBe(false);
    await pass(20);
    expect(isOpen()).toBe(true);
    box()?.querySelector("button")?.click();
    expect(isOpen()).toBe(false);
    await pass(60);
    expect(left).toEqual([]);
    // A touch beside the question answers it too.
    await pass(60);
    expect(isOpen()).toBe(true);
    box()?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(isOpen()).toBe(false);
  });

  it("never interrupts a recording that is playing", async () => {
    load(`${START}/items/x`);
    const audio = document.querySelector("audio");
    let paused = false;
    Object.defineProperty(audio, "paused", { get: () => paused });
    await pass(600);
    expect(isOpen()).toBe(false);
    paused = true;
    await pass(121);
    expect(isOpen()).toBe(true);
  });

  it("stays on its page while the start can't be reached, and tries again", async () => {
    ok = false;
    load(`${START}/depot`);
    await pass(151);
    expect(left).toEqual([]);
    expect(isOpen()).toBe(false);
    ok = true;
    await pass(152);
    expect(left).toHaveLength(1);
  });

  it("leaves an untouched start alone, but reads it again every half hour", async () => {
    load(START);
    await pass(600);
    expect(isOpen()).toBe(false);
    await pass(1201);
    expect(left).toHaveLength(1);
  });

  it("does nothing with a start that isn't a touch screen of this host", async () => {
    for (const home of ["https://elsewhere.invalid/touch", "/exhibits/trains", "javascript:0"]) {
      load(`${START}/depot`, home);
      await pass(300);
      expect([home, isOpen(), left]).toEqual([home, false, []]);
    }
  });
});
