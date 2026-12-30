import { describe, expect, it } from "vitest";
import { FEWEST_FOR_MOST, mostOf } from "./map-opening.js";

const pin = (name: string, lat: number, lng: number) => ({ name, at: { lat, lng } });
const names = (of: readonly { readonly name: string }[]) => of.map((p) => p.name);
/** An invented town: pins a few streets apart. */
const town = Array.from({ length: 12 }, (_, n) =>
  pin(`Town ${String(n)}`, 29.46 + (n % 4) * 0.004, -95.05 + Math.floor(n / 4) * 0.004),
);

describe("where a moving map opens (S-3380)", () => {
  it("leaves out a few pins far from the rest, and keeps the others in their order", () => {
    const next = pin("Next town", 29.51, -95.09);
    const all = [
      pin("Turkey", 41.01, 28.97),
      ...town,
      next,
      pin("Australia", -34.9, 138.57),
      pin("Another state", 32.5, -93.75),
    ];
    expect(names(mostOf(all))).toEqual([...names(town), "Next town"]);
  });

  it("keeps every pin of a map spread over a country", () => {
    const spread = [
      pin("A", 29.7, -95.3),
      pin("B", 32.8, -96.8),
      pin("C", 31.8, -106.4),
      pin("D", 25.9, -97.5),
      pin("E", 35.2, -101.8),
      pin("F", 40.7, -74),
      pin("G", 47.6, -122.3),
    ];
    expect(mostOf(spread)).toHaveLength(spread.length);
  });

  it("keeps what is near when more than half are on one spot", () => {
    const same = Array.from({ length: 9 }, () => pin("Same", 29.46, -95.05));
    const all = [...same, pin("Near", 29.5, -95.05), pin("Far", 41, 28.9)];
    expect(names(mostOf(all)).slice(-1)).toEqual(["Near"]);
  });

  it("never keeps fewer than half, and shows a few pins as they are", () => {
    const two = [
      ...town.slice(0, 6),
      ...town.slice(0, 6).map((p) => pin("Abroad", -p.at.lat, 100)),
    ];
    expect(mostOf(two).length).toBeGreaterThanOrEqual(two.length / 2);
    const few = [...town.slice(0, FEWEST_FOR_MOST - 2), pin("Far", 41, 28.9)];
    expect(mostOf(few)).toEqual(few);
    expect(mostOf([])).toEqual([]);
  });
});
