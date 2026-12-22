// The records map block in the Pages tab (S-494): kept as it is through the
// editor's rows, and counted as a map for the privacy notice's starter wording.
import { describe, expect, it } from "vitest";
import { legalDefaults } from "../settings/SiteSetupMore";
import { blockOf, blockRowOf, emptyBlock } from "./PagesTab";
import type { SitePageBlock, SitePages } from "./types";

describe("the records map block", () => {
  it("keeps its heading and 'Use linked places' through the editor", () => {
    const block = { type: "recordmap", heading: "All of it", linkedPlaces: true } as const;
    expect(blockOf(blockRowOf(block as SitePageBlock))).toEqual(block);
    expect(blockOf(blockRowOf({ type: "recordmap" }))).toEqual({
      type: "recordmap",
    });
    // Unticked: left out, never false.
    const row = blockRowOf(block);
    expect(blockOf({ ...row, linkedPlaces: false })).toEqual({
      type: "recordmap",
      heading: "All of it",
    });
    expect(blockOf(emptyBlock("recordmap"))).toEqual({ type: "recordmap" });
  });

  it("ticks Maps in the privacy notice's wording", () => {
    const pages = {
      pages: [
        {
          id: "2e5a7c9b-1d3f-4b6a-8c0e-4f6a8b0c2d4e",
          title: "Everything",
          address: "/everything",
          blocks: [{ type: "recordmap" }],
        },
      ],
    } as unknown as SitePages;
    expect(legalDefaults(pages, false).maps).toBe(true);
  });
});
