/** @vitest-environment jsdom */
import "../../words";
import { describe, expect, it } from "vitest";
import { panelCheck } from "./check";

const colors = {
  page: "#ffffff",
  text: "#222222",
  heading: "#111111",
  link: "#0b57a4",
  accent: "#f0792d",
  onAccent: "#1a1a1a",
  surface: "#f4f4f4",
};
const page = (settings: object) => [
  {
    id: "b1",
    elType: "container",
    settings: {},
    elements: [{ id: "h1", elType: "widget", widgetType: "heading", settings, elements: [] }],
  },
];
const run = (settings: object, advanced: boolean) =>
  panelCheck({ colors, baseSize: 16, advanced }, { pages: [], pictureUrl: () => "" })(
    page({ title: "Hours", ...settings }),
    "",
  ).map((i) => [i.id, i.level, i.code]);

describe("the accessibility panel's own check", () => {
  it("is quiet about the theme's own look, a link half typed or not", () => {
    expect(run({ link: { url: "nowh" } }, false)).toEqual([]);
  });

  it("with the lock on, names a colour outside the theme and stops on faint words", () => {
    expect(run({ title_color: "#dddddd" }, false)).toEqual([
      ["h1", "error", "outside-theme"],
      ["h1", "error", "builder_text_contrast"],
    ]);
  });

  it("with Advanced design, only warns", () => {
    expect(run({ title_color: "#dddddd" }, true)).toEqual([
      ["h1", "warning", "builder_text_contrast"],
    ]);
    expect(run({ title_color: "#1d3557" }, true)).toEqual([]);
  });
});
