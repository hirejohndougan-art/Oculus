// Untranslated words (T-139a, D-387): no admin screen or public-page module
// holds more literal text than i18n-literals.json allows, and no new file
// holds any; words move into the catalogs, never the other way.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASELINE,
  adminLiterals,
  countAll,
  overAllowance,
  publicLiterals,
} from "./i18n-literals.mjs";

describe("untranslated words (T-139a)", () => {
  it("counts JSX text and the attributes people read, not code", () => {
    const n = adminLiterals(
      `const a = <p className="x" aria-label="Close it" data-x="Words">Hello {name} <b>there</b> {" "} {t("k")}</p>;`,
    );
    // "Hello", "there" and aria-label; not the class, data attribute, space or t().
    expect(n).toBe(3);
    expect(adminLiterals(`const a = <Input label={t("common.save")} />;`)).toBe(0);
    expect(adminLiterals(`const a = <Input label={"Name"} />;`)).toBe(1);
    expect(
      adminLiterals(
        'const a = <p>{busy ? "Saving now" : "Save it"}{"x"}{`${n} records`}&nbsp;</p>;',
      ),
    ).toBe(4);
    expect(adminLiterals('const a = <Button text="Save" heading="Title words" />;')).toBe(2);
  });

  it("counts the text between tags in public html templates", () => {
    const n = publicLiterals(
      'const p = html`<h1 class="big">Browse ${x}</h1><p>${y}</p><a href="/x">More &rarr;</a>`;',
    );
    expect(n).toBe(2);
    expect(publicLiterals("const p = html`<p>${t('k')}</p>`; const q = `Not html`;")).toBe(0);
  });

  it("never lets a file hold more than its allowance, or a new file hold any", () => {
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
    expect(overAllowance(countAll(), baseline)).toEqual([]);
    expect(overAllowance({ "a.tsx": 2, "b.tsx": 1 }, { "a.tsx": 2 })).toHaveLength(1);
  });
});
