// Measurement conversion (T-192e, D-343): exact international factors, the
// other system's unit chosen by size, one decimal, and base units for search.
import { describe, expect, it } from "vitest";
import { convertedMeasurementText, measurementInBaseUnits, newKindText } from "./index.js";

const m = (dimensions: number[], unit: string) => ({ dimensions, unit });

describe("convertedMeasurementText", () => {
  it("gives inches as centimetres and centimetres as inches", () => {
    expect(convertedMeasurementText(m([8, 10], "in"))).toBe("20.3 × 25.4 cm");
    expect(convertedMeasurementText(m([20.3, 25.4], "cm"))).toBe("8 × 10 in.");
    expect(convertedMeasurementText(m([1], "ft"))).toBe("30.5 cm");
    expect(convertedMeasurementText(m([5], "mm"))).toBe("0.2 in.");
  });

  it("chooses a larger unit for large things", () => {
    expect(convertedMeasurementText(m([400], "cm"))).toBe("13.1 ft");
    expect(convertedMeasurementText(m([40, 2], "ft"))).toBe("12.2 × 0.6 m");
    expect(convertedMeasurementText(m([2], "kg"))).toBe("4.4 lb");
    expect(convertedMeasurementText(m([100], "g"))).toBe("3.5 oz");
    expect(convertedMeasurementText(m([3], "oz"))).toBe("85 g");
    expect(convertedMeasurementText(m([5], "lb"))).toBe("2.3 kg");
  });

  it("keeps tiny sizes from reading as 0, and leaves volumes and other values alone", () => {
    expect(convertedMeasurementText(m([0.1], "mm"))).toBe("0.0039 in.");
    expect(convertedMeasurementText(m([250], "ml"))).toBeUndefined();
    expect(convertedMeasurementText(m([1], "furlong"))).toBeUndefined();
    expect(convertedMeasurementText(m([], "cm"))).toBeUndefined();
    expect(convertedMeasurementText(m([-1], "cm"))).toBeUndefined();
    expect(convertedMeasurementText({ dimensions: [1], unit: "toString" })).toBeUndefined();
    expect(convertedMeasurementText("8 x 10 in")).toBeUndefined();
  });

  it("is part of the words a person reads", () => {
    expect(newKindText("measurement", m([8, 10], "in"))).toBe("8 × 10 in. (20.3 × 25.4 cm)");
    expect(newKindText("measurement", m([250], "ml"))).toBe("250 ml");
  });
});

describe("measurementInBaseUnits", () => {
  it("puts every unit of a quantity in one base unit, so they compare", () => {
    expect(measurementInBaseUnits(m([8, 10], "in"))).toEqual({
      quantity: "length",
      values: [203.2, 254],
    });
    expect(measurementInBaseUnits(m([1], "lb"))?.values[0]).toBeCloseTo(453.59237, 9);
    expect(measurementInBaseUnits(m([1.5], "l"))).toEqual({ quantity: "volume", values: [1500] });
    expect(measurementInBaseUnits(m([1], "pace"))).toBeUndefined();
  });
});
