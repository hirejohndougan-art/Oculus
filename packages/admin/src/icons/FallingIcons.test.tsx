// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FALLING_ICON_COUNT, FallingIcons, fallingIcons } from "./FallingIcons";
import { ARTIFACT_ICONS } from "./artifact-icons";

describe("the sign-in artwork (T-115)", () => {
  it("places the asked number of drawings, all different, smallest first", () => {
    const icons = fallingIcons(42);
    expect(icons).toHaveLength(FALLING_ICON_COUNT);
    expect(new Set(icons.map((icon) => icon.id)).size).toBe(FALLING_ICON_COUNT);
    const drawn = new Set(
      ARTIFACT_ICONS.filter((icon) => icon.palette === "").map((icon) => icon.id),
    );
    for (const icon of icons) expect(drawn.has(icon.id)).toBe(true);
    const sizes = icons.map((icon) => icon.size);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });

  it("gives the same layout for the same seed", () => {
    expect(fallingIcons(7)).toEqual(fallingIcons(7));
  });

  it("spreads the icons across the whole width", () => {
    const across = fallingIcons(3).map((icon) =>
      Number((icon.style as Record<string, string>)["--across"]),
    );
    expect(Math.min(...across)).toBeLessThan(0.05);
    expect(Math.max(...across)).toBeGreaterThan(0.95);
  });

  it("is hidden from screen readers, with decorative images", () => {
    const { getByTestId } = render(<FallingIcons />);
    const sky = getByTestId("falling-icons");
    expect(sky.getAttribute("aria-hidden")).toBe("true");
    const images = sky.querySelectorAll("img");
    expect(images).toHaveLength(FALLING_ICON_COUNT);
    for (const image of images) {
      expect(image.getAttribute("alt")).toBe("");
      expect(image.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/);
    }
  });
});
