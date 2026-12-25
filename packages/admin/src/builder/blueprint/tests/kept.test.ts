import { describe, expect, it } from "vitest";
import { lostKept } from "../kept";

const el = (id: string, ...elements: object[]) => ({ id, elType: "container", elements });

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
  it("holds nothing on a page with no locks", () => {
    expect(lostKept(undefined, [])).toBeUndefined();
    expect(lostKept([], [])).toBeUndefined();
  });
});
