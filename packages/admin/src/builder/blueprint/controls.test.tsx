// @vitest-environment jsdom
/** The settings panel's own fields (F41): their names, the keyboard, and what they ask for and save. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, useState, type ComponentType } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { setBlueprintHost, type BlueprintRequest } from "./wp";
import fixture from "./tests/config.fixture.json";

type Settings = Record<string, unknown>;
interface FieldProps {
  readonly control: object;
  readonly settings: Settings;
  readonly onChange: (patch: Settings) => void;
  readonly device: string;
  readonly setDevice: () => void;
}
let Field: ComponentType<FieldProps>;
let MediaSource: ComponentType<{ v: object; line: boolean; onChange: (v: object) => void }>;
let calls: BlueprintRequest[] = [];
let answer: (path: string) => unknown = () => [];

beforeAll(async () => {
  Object.assign(window, { BPB_CONFIG: fixture });
  setBlueprintHost({
    fetch: (request) => {
      calls.push(request);
      return Promise.resolve(answer(request.path));
    },
    media: () => Promise.resolve([]),
  });
  ({ Field, MediaSource } = (await import("./controls")) as unknown as {
    Field: typeof Field;
    MediaSource: typeof MediaSource;
  });
});
afterEach(() => {
  cleanup();
  calls = [];
  answer = () => [];
});

/** A field whose changes are kept, as the panel keeps them; and each change. */
function shown(control: object, first: Settings) {
  const changes: Settings[] = [];
  const Held = () => {
    const [settings, set] = useState(first);
    return createElement(Field, {
      control,
      settings,
      device: "desktop",
      setDevice: () => undefined,
      onChange: (patch) => {
        changes.push(patch);
        set((now) => ({ ...now, ...patch }));
      },
    });
  };
  render(createElement(Held));
  return changes;
}
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

it("each field of a group has its name", () => {
  shown({ name: "look", type: "typography", label: "Typography" }, {});
  fireEvent.click(screen.getByRole("button", { name: "Typography" }));
  expect(screen.getByRole("combobox", { name: "Weight" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Global font" })).toBeTruthy();
  expect(screen.getByRole("spinbutton", { name: "Size" })).toBeTruthy();
});

it("a list entry's field has its own name, though the element has one called the same", () => {
  const title = { name: "title", type: "text", label: "Title" };
  shown(title, { title: "The whole" });
  const steps = { name: "steps", type: "repeater", label: "Steps", fields: [title] };
  shown(steps, { steps: [{ _id: "a", title: "First" }] });
  fireEvent.click(screen.getByRole("button", { name: /^Steps #1|^First/ }));
  const fields = screen.getAllByLabelText<HTMLInputElement>("Title");
  expect(fields.map((f) => f.value)).toEqual(["The whole", "First"]);
});

it("a page found by its name can be chosen with the keyboard", async () => {
  answer = () => [{ id: "p", type: "post", subtype: "page", title: "Visit us", url: "/visit" }];
  const changes = shown({ name: "link", type: "url", label: "Link" }, {});
  const box = screen.getByRole("textbox", { name: "Link" });
  act(() => {
    box.focus();
  });
  fireEvent.change(box, { target: { value: "visit us" } });
  const list = await screen.findByRole("listbox");
  const option = await within(list).findByRole("button", { name: /Visit us/ });
  // What Tab does: the box is left for what was found.
  act(() => {
    option.focus();
  });
  expect(document.contains(option)).toBe(true);
  fireEvent.click(option);
  expect(changes.at(-1)).toMatchObject({ link: { url: "/visit" } });
});

it("a link to a record or a search isn't looked up as a page's name", async () => {
  shown({ name: "link", type: "url", label: "Link" }, { link: { url: "record:abc" } });
  shown({ name: "other", type: "url", label: "Other" }, { other: { url: "search:lamps" } });
  await wait(400);
  expect(calls).toEqual([]);
});

it("text that was only clicked in isn't a change", () => {
  const changes = shown(
    { name: "editor", type: "wysiwyg", label: "Words" },
    { editor: "<p>Open &nbsp;daily<br/></p>" },
  );
  const area = screen.getByRole("textbox", { name: "Words" });
  fireEvent.focus(area);
  fireEvent.blur(area);
  expect(changes).toEqual([]);
  area.innerHTML = "<p>Closed</p>";
  fireEvent.input(area);
  fireEvent.blur(area);
  expect(changes).toEqual([{ editor: "<p>Closed</p>" }]);
});

it("a color typed by hand is only ever one the page can keep", () => {
  const changes = shown({ name: "ink", type: "color", label: "Ink" }, {});
  fireEvent.click(screen.getByRole("button", { name: /^Choose color/ }));
  const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Color value" });
  for (const typed of ["#1", "#1f4d3f", "hsl(0, 100%, 50%)", "red", ""])
    fireEvent.change(box, { target: { value: typed } });
  expect(changes.map((c) => c.ink)).toEqual(["#1f4d3f", "#ff0000", ""]);
});

it("a picture's source, once found, is put with the picture as it is by then", async () => {
  let found: (words: object) => void = () => undefined;
  answer = () => new Promise((resolve) => (found = resolve));
  const seen: object[] = [];
  const Held = () => {
    const [v, set] = useState<object>({ id: "record:abc", url: "/p", alt: "" });
    return createElement(
      "div",
      null,
      createElement(MediaSource, {
        v,
        line: true,
        onChange: (next) => {
          seen.push(next);
          set(next);
        },
      }),
      createElement(
        "button",
        {
          onClick: () => {
            set((now) => ({ ...now, alt: "A bridge" }));
          },
        },
        "Describe",
      ),
    );
  };
  render(createElement(Held));
  fireEvent.click(screen.getByRole("button", { name: "Fill in its source" }));
  fireEvent.click(screen.getByRole("button", { name: "Describe" }));
  act(() => {
    found({ source: "The archive", entry: "Bridge, 1909" });
  });
  await waitFor(() => {
    expect(seen).toEqual([
      {
        id: "record:abc",
        url: "/p",
        alt: "A bridge",
        source: "The archive",
        entry: "Bridge, 1909",
      },
    ]);
  });
});
