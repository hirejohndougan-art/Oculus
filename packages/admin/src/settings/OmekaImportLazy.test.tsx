// @vitest-environment jsdom
// The Omeka S import screen loads on first use (train-M3-6, S-546): the lazy
// wrapper shows the screen itself once its chunk arrives.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./OmekaImport", () => ({
  OmekaImport: () => <h2>Import from Omeka S (stand-in)</h2>,
}));

describe("OmekaImportLazy", () => {
  it("shows the import screen once its module has loaded", async () => {
    const { OmekaImportLazy } = await import("./OmekaImportLazy");
    render(<OmekaImportLazy />);
    expect(await screen.findByText("Import from Omeka S (stand-in)")).toBeTruthy();
  });
});
