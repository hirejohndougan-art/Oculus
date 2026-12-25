import { describe, expect, it } from "vitest";
import { keptIn, lostKept } from "../kept";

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
