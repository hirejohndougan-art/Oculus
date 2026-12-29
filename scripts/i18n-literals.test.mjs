// Untranslated words (T-139a, D-387): no admin screen or public-page module
// holds more literal text than i18n-literals.json allows, and no new file
// holds any; words move into the catalogs, never the other way.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASELINE,
  adminLiterals,
  adminWordsInCode,
  countAll,
  makesPages,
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

  it("counts an admin file's labels, helpers and messages, not what only code reads (S-465)", () => {
    expect(adminWordsInCode('const L = { open: "Out on loan", label: "Open" };')).toBe(2);
    expect(adminWordsInCode("const f = (n) => `Kept ${n} records`;")).toBe(1);
    expect(adminWordsInCode('const L = { get label() { return t("a.b"); }, title: "a.b" };')).toBe(
      0,
    );
    expect(
      adminWordsInCode(
        'if (x === "Out on loan") throw new Error("Not a number here"); console.error("No words");',
      ),
    ).toBe(0);
    // A typeface's name is the same in every language.
    expect(adminWordsInCode('const F = { a: "Open Sans" };')).toBe(0);
  });

  it("allows an admin file no literal at all, whatever the allowances say (S-465)", () => {
    const file = "packages/admin/src/x.ts";
    expect(overAllowance({ [file]: 1 }, { [file]: 1 })).toHaveLength(1);
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
    expect(Object.keys(baseline).filter((f) => f.startsWith("packages/admin/"))).toEqual([]);
  });

  it("counts the text between tags in public html templates", () => {
    const n = publicLiterals(
      'const p = html`<h1 class="big">Browse ${x}</h1><p>${y}</p><a href="/x">More &rarr;</a>`;',
    );
    expect(n).toBe(2);
    expect(publicLiterals("const p = html`<p>${t('k')}</p>`; const q = `Not html`;")).toBe(0);
  });

  it("looks into every api file that writes markup, whatever its name (S-2039)", () => {
    expect(makesPages("visitor-thanks.ts", "const p = html`<p>Thank you</p>`;")).toBe(true);
    expect(makesPages("public-words.ts", 'const a = { label: "Search" };')).toBe(true);
    expect(makesPages("rate-limit.ts", "const p = `<p>Not a page</p>`;")).toBe(false);
  });

  it("counts across ${} gaps, plain attribute words and words built in helpers (S-397)", () => {
    // A tag split by a ${} is still one tag: its attributes aren't text.
    expect(publicLiterals('const p = html`<a href="${u}" class="x ${c}">${y}</a>`;')).toBe(0);
    // alt, title, aria-label and placeholder given as plain words count.
    expect(
      publicLiterals(
        'const p = html`<img alt="A depot" /><input placeholder="Search here" title="${t}" aria-label="Close" />`;',
      ),
    ).toBe(3);
    // Words passed in from a helper, and a fallback words string.
    expect(
      publicLiterals(
        'const a = { label: "Search", id: "Not words", heading: h ?? "Recent additions" };',
      ),
    ).toBe(2);
    expect(publicLiterals('const a = { label: pt("k"), x: y ?? "single" };')).toBe(0);
  });

  it("counts no words in a piece of a tag made on its own (S-466)", () => {
    expect(publicLiterals('const a = on ? html`aria-current="true"` : html` required`;')).toBe(0);
    expect(publicLiterals("const a = html`open the door`;")).toBe(1);
  });

  it("fails when a count fell without the baseline, and for entries of files that are gone", () => {
    expect(overAllowance({ "a.tsx": 1 }, { "a.tsx": 3 })).toHaveLength(1);
    expect(overAllowance({}, { "gone.tsx": 2 })).toHaveLength(1);
    expect(overAllowance({ "a.tsx": 2 }, { "a.tsx": 2 })).toEqual([]);
  });

  it("never lets a file hold more than its allowance, or a new file hold any", () => {
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
    expect(overAllowance(countAll(), baseline)).toEqual([]);
    expect(overAllowance({ "a.tsx": 2, "b.tsx": 1 }, { "a.tsx": 2 })).toHaveLength(1);
  });
});
