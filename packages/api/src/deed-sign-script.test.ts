// @vitest-environment jsdom
/// <reference lib="dom" />
// The deed form's own script on a small screen (F26): a form shown again
// opens at the step with a problem whatever kind of question it is beside
// (S-1753); a photo that couldn't be sent, and one still being sent, are said
// beside the send button, not only on a step out of sight (S-1753); and a
// second finger or a palm on the signature pad adds nothing (S-1754). jsdom
// draws nothing and has no screen width, so both are stood in for here.
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_SCRIPT } from "./deed-sign-script.js";

const steps = () => [...document.querySelectorAll<HTMLElement>(".step")];
const beside = () => document.querySelector(".send-status")?.textContent;
const one = <T extends Element>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

function load(problemIn?: number): void {
  const problem = (n: number) =>
    problemIn === n ? '<p class="problem" id="p-x">Choose one.</p>' : "";
  document.body.innerHTML = `<form class="deed-form" action="/deed-of-gift/x">
    <input type="hidden" name="seal" value="s" />
    <section class="step" data-step-title="You">${problem(0)}</section>
    <section class="step" data-step-title="Photos"><div class="files" data-block="photos">
      <ul class="file-list"></ul><p data-files-hint="photos"></p><p class="file-status"></p></div>
      <input type="hidden" id="f.photos" name="f.photos" value="" />
      <fieldset>${problem(1)}</fieldset></section>
    <section class="step" data-step-title="Sign"><div class="field">
      <div class="sign" data-block="name"></div><input type="hidden" id="d.name" value="" />
      <input id="a.name" /></div></section>
    <div class="send"><p><button type="submit">Send</button></p><p class="send-status"></p></div>
  </form>`;
  runInThisContext(SIGN_SCRIPT);
}

function choose(file: File): void {
  const input = one<HTMLInputElement>("input[type=file]");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new Event("change"));
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined }));
  Element.prototype.scrollIntoView = () => undefined;
  const nothing = () => undefined;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: nothing,
    beginPath: nothing,
    moveTo: nothing,
    lineTo: nothing,
    stroke: nothing,
  } as never);
  HTMLCanvasElement.prototype.setPointerCapture = nothing;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the deed form's steps on a phone", () => {
  it("open at the first, or at the step with a problem beside a choice", () => {
    load();
    expect(steps().map((s) => s.hidden)).toEqual([false, true, true]);
    load(1);
    expect(steps().map((s) => s.hidden)).toEqual([true, false, true]);
  });

  it("say beside the send button that a photo is still being sent, or wasn't", async () => {
    let answer: (reply: unknown) => void = () => undefined;
    vi.stubGlobal("fetch", () => new Promise((resolve) => (answer = resolve)));
    load();
    choose(new File(["x"], "barn.jpg"));
    const sent = new Event("submit", { cancelable: true });
    one("form").dispatchEvent(sent);
    expect(sent.defaultPrevented).toBe(true);
    expect(beside()).toContain("Please wait");
    answer({
      ok: true,
      json: () => Promise.resolve({ file: { id: "i", name: "barn.jpg", size: 1 } }),
    });
    await vi.waitFor(() => {
      expect(beside()).toBe("");
    });
    expect(one<HTMLInputElement>("[name='f.photos']").value).toBe("i");
    choose(new File(["x"], "mill.jpg"));
    answer({ ok: false, json: () => Promise.resolve({ message: "It is empty." }) });
    await vi.waitFor(() => {
      expect(beside()).toBe("mill.jpg: It is empty.");
    });
  });
});

describe("the signature pad", () => {
  it("draws with one finger: a palm resting on it adds nothing", () => {
    load();
    const canvas = one<HTMLCanvasElement>("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 300,
    } as DOMRect);
    const touch = (type: string, pointerId: number, x: number, y: number) => {
      const event = new MouseEvent(type, { clientX: x, clientY: y });
      Object.defineProperty(event, "pointerId", { value: pointerId });
      canvas.dispatchEvent(event);
    };
    touch("pointerdown", 1, 10, 10);
    touch("pointermove", 1, 20, 20);
    touch("pointerdown", 2, 900, 290);
    touch("pointermove", 2, 901, 291);
    touch("pointermove", 1, 30, 30);
    touch("pointerup", 2, 901, 291);
    touch("pointermove", 1, 40, 40);
    touch("pointerup", 1, 40, 40);
    expect(JSON.parse(one<HTMLInputElement>("[id='d.name']").value)).toMatchObject({
      strokes: [[10, 10, 20, 20, 30, 30, 40, 40]],
    });
  });
});
