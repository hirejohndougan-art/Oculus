// The message form names what it keeps and who reads it, and links to the
// site's privacy page when one is live (T-196c5). Every name is invented.
import { describe, expect, it } from "vitest";
import { itemMessageFormPage } from "./item-message-page.js";
import { DEFAULT_LOOK } from "./public-pages.js";

const RECORD = "0b0e0c4a-1111-4222-8333-4444555566ab";
const look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };

describe("the message form's privacy line (T-196c5)", () => {
  it("says who reads a message, with no link while the site has no privacy page", () => {
    const body = itemMessageFormPage(look, RECORD, "An invented picnic", { token: "t" }).body;
    expect(body).toContain("Only the staff who look after this site read what you send");
    expect(body).not.toContain('href="/privacy"');
  });

  it("links to the site's live privacy page", () => {
    const withPrivacy = {
      ...look,
      legal: [
        { label: "Terms of use", href: "/terms-of-use" },
        { label: "Privacy", href: "/privacy" },
      ],
    };
    const body = itemMessageFormPage(withPrivacy, RECORD, "An invented picnic", {
      token: "t",
    }).body;
    expect(body).toMatch(/<a href="\/privacy">Our privacy page says more\.<\/a>/);
  });
});
