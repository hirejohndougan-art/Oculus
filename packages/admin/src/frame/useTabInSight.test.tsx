// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTabInSight } from "./useTabInSight";

function Row(props: { readonly at: string }) {
  const row = useTabInSight<HTMLElement>(props.at);
  return (
    <nav ref={row}>
      <a href="/a" aria-current={props.at === "a" ? "page" : undefined}>
        a
      </a>
      <a href="/b" aria-current={props.at === "b" ? "page" : undefined}>
        b
      </a>
    </nav>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a sliding row of tabs (S-3650)", () => {
  it("brings the open tab to its middle and says where there is more", () => {
    // A row 100 wide holding 300, its second tab from 200 to 300.
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(100);
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(300);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const left = this.tagName === "NAV" ? 0 : this.textContent === "a" ? 0 : 200;
      return new DOMRect(left, 0, 100, 40);
    });
    const view = render(<Row at="a" />);
    const row = screen.getByRole("navigation");
    expect(row.style.maskImage).toMatch(
      /^linear-gradient\(to right, (#000|rgb\(0, 0, 0\)), .*transparent\)$/,
    );
    view.rerender(<Row at="b" />);
    expect(row.scrollLeft).toBe(200);
    expect(row.style.maskImage).toMatch(/^linear-gradient\(to right, transparent/);
  });
});
