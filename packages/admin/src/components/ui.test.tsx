// @vitest-environment jsdom
// One look for the shared controls (S-3690, S-3700).
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { BackLink, Button } from "./ui";
import { TextInput } from "../records/controls";
import styles from "./ui.module.css";

afterEach(() => {
  cleanup();
});

describe("the shared controls", () => {
  it("makes a button the page's main one unless it says otherwise", () => {
    render(
      <>
        <Button>Save</Button>
        <Button variant="secondary">Cancel</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Save" }).className).toContain(styles.primary);
    expect(screen.getByRole("button", { name: "Cancel" }).className).toContain(styles.secondary);
  });

  it("asks for a whole day with the calendar", () => {
    render(<TextInput day label="Day it left" value="2026-12-31" onChange={() => undefined} />);
    const box = screen.getByLabelText<HTMLInputElement>("Day it left");
    expect(box.type).toBe("date");
    expect(box.value).toBe("2026-12-31");
  });

  it("names the way back in words, its arrow left to the style sheet", () => {
    render(
      <MemoryRouter>
        <BackLink href="/people">Back to People</BackLink>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Back to People" }).getAttribute("href")).toBe(
      "/people",
    );
  });
});
