// The record editor's rights pick list matches core's accepted rights (D-011),
// and a site's hidden choices leave it but never a record's own value (T-112).
import { describe, expect, it } from "vitest";
import { RIGHTS_TERMS } from "../../../core/src/rights";
import { RIGHTS_CHOICES, offeredRights, rightsOptions } from "./rightsChoices";

const CNE = "http://rightsstatements.org/vocab/CNE/1.0/";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";

describe("the rights pick list", () => {
  it("offers exactly core's accepted rights, in core's order, each with a meaning and a page", () => {
    expect(RIGHTS_CHOICES().map((c) => c.uri)).toEqual(RIGHTS_TERMS.map((t) => t.uri));
    for (const c of RIGHTS_CHOICES()) {
      expect([c.uri, c.meaning.length > 20, c.page.startsWith("https://")]).toEqual([
        c.uri,
        true,
        true,
      ]);
    }
  });

  it("keeps a stored value that isn't on the list as its own option", () => {
    const old = "https://creativecommons.org/licenses/by/3.0/";
    expect(rightsOptions(old).at(-1)).toEqual({ id: old, label: `Other: ${old}` });
    expect(rightsOptions(INC)).toHaveLength(RIGHTS_CHOICES().length + 1);
    expect(rightsOptions("")[0]).toEqual({ id: "", label: "None chosen" });
  });

  it("leaves out the site's hidden choices, except the record's own", () => {
    expect(offeredRights([INC]).some((c) => c.uri === INC)).toBe(false);
    expect(rightsOptions(CNE, [INC]).some((o) => o.id === INC)).toBe(false);
    expect(rightsOptions(INC, [INC]).at(-1)).toEqual({
      id: INC,
      label: "In Copyright (InC) (hidden on this site)",
    });
  });
});
