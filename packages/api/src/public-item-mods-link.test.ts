// The MODS link on every public item page (S-491), beside JSON-LD (and a
// unit's EAD and MARC): the record's own MODS 3.8 download. Every record is
// invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import type { PublicItemView } from "./public-api.js";

const RECORD = "0b0e0c4a-1111-4222-8333-4444555566ab";
const look = { ...DEFAULT_LOOK, siteName: "Invented Library", logo: undefined };

const view: PublicItemView = {
  id: `https://library.example/records/${RECORD}`,
  recordId: RECORD,
  dublinCore: { title: ["An invented lantern"] },
  files: [],
};

describe("the MODS link", () => {
  it("is in the item page's other formats, for a record that isn't a unit too", () => {
    const body = itemPage(look, view).body;
    const links = /<ul class="format-links">[\s\S]*?<\/ul>/.exec(body)?.[0] ?? "";
    expect(links).toContain(`<a href="/records/${RECORD}/mods">MODS record (MODS 3.8)</a>`);
    expect(links).not.toContain("/marc");
  });
});
