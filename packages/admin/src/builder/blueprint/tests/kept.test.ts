import { describe, expect, it } from "vitest";
import { keptIn, keptNow, lostKept } from "../kept";

/** A box with something in it, or a widget. */
const el = (id: string, ...elements: object[]) =>
  elements.length === 0
    ? { id, elType: "widget", settings: {} }
    : { id, elType: "container", settings: {}, elements };

describe("the elements a page always keeps (T-205a)", () => {
  const kept = [
    { id: "mission", why: "Mission stays" },
    { id: "visit", why: "Visit stays" },
  ];
  it("lets them be anywhere on the page", () => {
    expect(lostKept(kept, [el("a", el("mission"), el("b", el("visit")))])).toBeUndefined();
    expect(lostKept(kept, [el("visit"), el("mission")])).toBeUndefined();
  });
  it("names the first one that is gone, with whatever held it", () => {
    expect(lostKept(kept, [el("a", el("mission"))])?.why).toBe("Visit stays");
    expect(lostKept(kept, [])?.id).toBe("mission");
  });
  it("counts one hidden from every visitor, or a box emptied, as gone (T-205d)", () => {
    const all = { _hide_desktop: "yes", _hide_tablet: "yes", _hide_mobile: "yes" };
    const mission = (settings: object) => ({ ...el("mission"), settings });
    expect(lostKept(kept, [mission({ _draft: "yes" }), el("visit")])?.id).toBe("mission");
    expect(lostKept(kept, [mission(all), el("visit")])?.id).toBe("mission");
    expect(lostKept(kept, [mission({ _hide_mobile: "yes" }), el("visit")])).toBeUndefined();
    const empty = { id: "mission", elType: "container", settings: {}, elements: [] };
    expect(lostKept(kept, [empty, el("visit")])?.id).toBe("mission");
    // Hidden before too: another change isn't held up by it.
    const old = [mission({ _draft: "yes" }), el("visit")];
    expect(lostKept(kept, old, old)).toBeUndefined();
  });
  it("finds the kept element in what would be deleted (T-205d)", () => {
    expect(keptIn(kept, el("a", el("b", el("visit"))))?.id).toBe("visit");
    expect(keptIn(kept, el("mission"))?.id).toBe("mission");
    expect(keptIn(kept, el("a", el("b")))).toBeUndefined();
    expect(keptIn(undefined, el("mission"))).toBeUndefined();
    expect(keptIn(kept, null)).toBeUndefined();
  });
  it("holds nothing on a page with no locks", () => {
    expect(lostKept(undefined, [])).toBeUndefined();
    expect(lostKept([], [])).toBeUndefined();
  });
});

describe("the main menu a header always keeps (T-206a)", () => {
  const kept = [{ mainMenu: true as const, why: "The menu stays" }];
  const menu = (id: string, settings: object = { menu: "main" }) => ({
    id,
    elType: "widget",
    widgetType: "nav-menu",
    settings,
  });
  const header = [el("row", menu("m"), el("logo"))];

  it("refuses its removal, hiding it, or choosing another menu in its place", () => {
    expect(lostKept(kept, [el("row", el("logo"))], header)?.why).toBe("The menu stays");
    expect(lostKept(kept, [el("row", menu("m", { menu: "footer" }))], header)).toBeDefined();
    expect(lostKept(kept, [el("row", menu("m", { _draft: "yes" }))], header)).toBeDefined();
    expect(lostKept(kept, [el("logo"), el("b", menu("m", {}))], header)).toBeUndefined();
  });
  it("lets another main menu take its place, whatever its ID", () => {
    expect(lostKept(kept, [el("row", menu("new"))], header)).toBeUndefined();
  });
  it("locks the only one, and neither of two", () => {
    expect(keptNow(kept, header)).toEqual([{ id: "m", why: "The menu stays" }]);
    expect(keptNow(kept, [el("row", menu("m"), menu("n"))])).toEqual([]);
    expect(keptNow(undefined, header)).toEqual([]);
    expect(keptIn(keptNow(kept, header), header[0])?.id).toBe("m");
  });
  it("holds nothing up in a header that had none", () => {
    expect(lostKept(kept, [el("logo")], [el("logo"), el("x")])).toBeUndefined();
  });
});

describe("an exhibit's link back to the main site (T-207d)", () => {
  const kept = [
    { mainMenu: true as const, why: "The menu stays" },
    { siteLink: true as const, why: "The link stays" },
  ];
  const widget = (id: string, widgetType: string) => ({
    id,
    elType: "widget",
    widgetType,
    settings: {},
  });
  const header = [el("row", widget("m", "nav-menu"), widget("l", "site-link"))];

  it("is refused its removal, and locked while it is the only one", () => {
    expect(lostKept(kept, [el("row", widget("m", "nav-menu"))], header)?.why).toBe(
      "The link stays",
    );
    expect(lostKept(kept, [el("row", widget("l", "site-link"))], header)?.why).toBe(
      "The menu stays",
    );
    expect(keptNow(kept, header).map((k) => k.id)).toEqual(["m", "l"]);
    expect(
      lostKept(kept, [el("row", widget("l2", "site-link"), widget("m2", "nav-menu"))], header),
    ).toBeUndefined();
  });
});
