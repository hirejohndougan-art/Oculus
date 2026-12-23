// @vitest-environment jsdom
// A sentence with an element inside it, and labels read when they are shown (S-465).
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { applyAdminLanguage } from "./i18n";
import { tx } from "./tx";

afterEach(() => {
  applyAdminLanguage("en");
});

describe("tx()", () => {
  it("puts elements where the message names them, and text as text", () => {
    render(
      <p data-testid="p">
        {tx("admin.frame.not_found.give_a_site_its_public_address", { link: <a href="/x">the page</a> })}
      </p>,
    );
    expect(screen.getByRole("link", { name: "the page" }).getAttribute("href")).toBe("/x");
    expect(screen.getByTestId("p").textContent).toBe(
      "Give a site its public address under the page.",
    );
  });

  it("shows markup in a value as the letters it is", () => {
    render(<p data-testid="q">{tx("common.required", { label: "<b>x</b>" })}</p>);
    expect(screen.getByTestId("q").textContent).toBe("<b>x</b> (required)");
    expect(document.querySelector("b")).toBeNull();
  });

  it("shows nothing for a value that isn't there", () => {
    render(<p data-testid="r">{tx("common.required", { label: null })}</p>);
    expect(screen.getByTestId("r").textContent).toBe(" (required)");
  });
});
