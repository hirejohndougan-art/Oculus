// The deed form's own wording by language (T-089), without a database:
// every language says everything English says, a draft is never used
// unless asked for, problems are worded by their code, and the script in
// each language is one script with only its words changed. The sheet a
// fluent reader checks (docs/DEED_FORM_WORDING.md) is this table, written out.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  APPROVED_WORDINGS,
  DEED_FORM_WORDINGS,
  ENGLISH_WORDS,
  deedFormWords,
  fileProblemWords,
  problemWords,
  type DeedFormWords,
} from "./deed-form-words.js";
import { signScriptPath } from "./deed-form-page.js";
import { SIGN_SCRIPT, signScript } from "./deed-sign-script.js";

const EN = ENGLISH_WORDS;
const ES = deedFormWords("es", { drafts: true });
const others = Object.entries(DEED_FORM_WORDINGS).filter(([tag]) => tag !== "en");

/** A wording's entries as text, its functions called with named placeholders. */
function entries(words: DeedFormWords): [string, string][] {
  const out: [string, string][] = [];
  const walk = (prefix: string, value: unknown): void => {
    if (typeof value === "string") out.push([prefix, value]);
    else if (typeof value === "function") {
      const names = /^\(([^)]*)\)/.exec(String(value))?.[1]?.split(",") ?? [];
      const made: unknown = (value as (...a: unknown[]) => unknown)(
        ...names.map((n) => (n.trim() === "row" ? 3 : `[${n.trim()}]`)),
      );
      out.push([prefix, String(made)]);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        walk(prefix === "" ? key : `${prefix}.${key}`, inner);
      }
    }
  };
  walk("", words);
  return out;
}

const placeholders = (text: string): string[] =>
  (text.match(/\{[a-z]+\}|\[[a-z]+\]/g) ?? []).sort();

describe("the form's wording tables", () => {
  it("says in every language everything English says, with the same blanks to fill", () => {
    const english = new Map(entries(EN));
    expect(others.length).toBeGreaterThan(0);
    for (const [tag, words] of others) {
      expect(words.language).toBe(tag);
      const theirs = new Map(entries(words));
      for (const [key, text] of english) {
        // English keeps core's sentences for problems, so it lists none.
        expect(theirs.has(key), `${tag} has no "${key}"`).toBe(true);
        const said = theirs.get(key) ?? "";
        expect(said.trim(), `${tag} "${key}" is empty`).not.toBe("");
        expect([tag, key, placeholders(said)]).toEqual([tag, key, placeholders(text)]);
      }
      // Every item list column English names.
      expect(Object.keys(words.columns).sort()).toEqual(Object.keys(EN.columns).sort());
      // No markup and nothing that isn't text in any entry.
      for (const [key, text] of theirs) {
        expect([tag, key, /[<>]|&[a-z#]/.test(text)]).toEqual([tag, key, false]);
      }
    }
  });

  it("has the paper form's countersignature heading, approved the same way (S-128)", () => {
    expect(EN.acceptedForOrganization).toBe("Accepted for the organization");
    expect(deedFormWords("es").acceptedForOrganization).toBe(
      APPROVED_WORDINGS.has("es")
        ? "Aceptado en nombre de la organización"
        : "Accepted for the organization",
    );
    expect(deedFormWords("es-MX", { drafts: true }).acceptedForOrganization).toBe(
      "Aceptado en nombre de la organización",
    );
    expect(deedFormWords("fr", { drafts: true }).acceptedForOrganization).toBe(
      "Accepted for the organization",
    );
  });

  it("uses a translation only once it is approved, or where drafts were asked for", () => {
    expect(APPROVED_WORDINGS.has("en")).toBe(true);
    for (const [tag, words] of others) {
      const used = deedFormWords(tag);
      expect(used === words).toBe(APPROVED_WORDINGS.has(tag));
      expect(deedFormWords(tag, { drafts: true })).toBe(words);
    }
    // A region or script after the language is the same language; anything else is English.
    expect(deedFormWords("es-MX", { drafts: true })).toBe(ES);
    expect(deedFormWords("ES", { drafts: true })).toBe(ES);
    for (const tag of [
      "en",
      "en-US",
      "vi",
      "",
      "es_MX",
      "constructor",
      "__proto__",
      "x".repeat(99),
    ]) {
      expect(deedFormWords(tag, { drafts: true })).toBe(EN);
    }
  });

  it("words a problem by its code, with the block's own label, and keeps English for a code it has no words for", () => {
    const issue = (code: string, path: (string | number)[] = ["answers", "b"]) => ({
      code,
      path,
      message: `English for ${code}`,
    });
    const question = { id: "b", type: "name", label: "Nombre completo" };
    expect(problemWords(EN, issue("required"), question)).toBe("English for required");
    expect(problemWords(ES, issue("required"), question)).toBe(
      "«Nombre completo» necesita una respuesta.",
    );
    expect(
      problemWords(ES, issue("required"), { id: "b", type: "agreement", text: "Soy el dueño." }),
    ).toBe("Debe aceptar «Soy el dueño.».");
    expect(problemWords(ES, issue("required", ["answers", "b", 0, "description"]), question)).toBe(
      "Cada fila necesita una descripción.",
    );
    expect(problemWords(ES, issue("required"), undefined)).toBe("English for required");
    expect(problemWords(ES, issue("invalid_email"), question)).toContain("correo electrónico");
    expect(problemWords(ES, issue("link_closed", ["link"]), undefined)).toContain("enlace");
    for (const code of ["some_new_code", "constructor", "toString"]) {
      expect(problemWords(ES, issue(code), question)).toBe(`English for ${code}`);
    }
    expect(fileProblemWords(ES, "file_too_large", "English")).toContain("25 MB");
    expect(fileProblemWords(ES, "hasOwnProperty", "English")).toBe("English");
    expect(fileProblemWords(EN, "file_too_large", "English")).toBe("English");
  });
});

describe("the form's script in each language", () => {
  it("is the English script with only its words changed, and still a script", () => {
    expect(signScriptPath("en")).toBe("/deed-of-gift/sign.js");
    expect(signScriptPath("es")).toBe("/deed-of-gift/sign.es.js");
    const table = /\n {2}var W = (\{.*\});\n/;
    expect(SIGN_SCRIPT).toMatch(table);
    for (const [tag, words] of others) {
      const code = signScript(words.script);
      expect(() => new Script(code)).not.toThrow();
      expect([tag, code.replace(table, "")]).toEqual([tag, SIGN_SCRIPT.replace(table, "")]);
      const written: unknown = JSON.parse(table.exec(code)?.[1] ?? "null");
      expect(written).toEqual(words.script);
    }
    // Words can't end the script or start markup, whatever they hold.
    const odd = signScript({ ...EN.script, back: '</script><b>&"\\ ' });
    expect(() => new Script(odd)).not.toThrow();
    expect(odd).not.toContain("</script>");
    expect(odd).not.toContain(" ");
    expect((JSON.parse(table.exec(odd)?.[1] ?? "null") as { back: string }).back).toBe(
      '</script><b>&"\\ ',
    );
  });
});

describe("the sheet a fluent reader checks", () => {
  it("is the wording tables written out (docs/DEED_FORM_WORDING.md)", () => {
    const english = entries(EN);
    const lines = [
      "# The deed of gift form's own wording",
      "",
      "Everything a donor reads on the online deed of gift form that isn't the organization's own template: buttons, hints, problems and the thank-you pages (T-089); and the paper form's heading over the organization's countersignature, \"Accepted for the organization\" (`acceptedForOrganization`, S-128). Each translation is read by a fluent speaker and approved by John before a public form uses it; until then the form's own wording stays English.",
      "",
      "This file is written from `packages/api/src/deed-form-words.ts` (run `OCULUS_WRITE_WORDING_SHEET=1 npx vitest run packages/api/src/deed-form-words.test.ts` after changing the table). Words in [square brackets] or {curly brackets} are filled in on the page: an organization's name, a question, a file's name, a number.",
      "",
      "To read a draft on a test install, start it with `OCULUS_DEED_FORM_DRAFT_WORDING=on` and open a form whose template is in that language. To approve a language, add it to `APPROVED_WORDINGS` in that file and change its status below.",
    ];
    for (const [tag, words] of others) {
      const theirs = new Map(entries(words));
      const name = new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;
      lines.push(
        "",
        `## ${name} (\`${tag}\`)`,
        "",
        `Status: ${APPROVED_WORDINGS.has(tag) ? "approved" : "draft, not yet approved; not shown on public forms"}.`,
        "",
        "| Where | English | Translation |",
        "| --- | --- | --- |",
      );
      const cell = (text: string) => text.replace(/\|/g, "\\|");
      const keys = [...new Set([...english.map(([k]) => k), ...theirs.keys()])];
      const en = new Map(english);
      for (const key of keys) {
        if (key === "language") continue;
        lines.push(
          `| \`${key}\` | ${cell(en.get(key) ?? "(core's own sentence)")} | ${cell(theirs.get(key) ?? "")} |`,
        );
      }
    }
    const sheet = `${lines.join("\n")}\n`;
    const path = fileURLToPath(new URL("../../../docs/DEED_FORM_WORDING.md", import.meta.url));
    if (process.env.OCULUS_WRITE_WORDING_SHEET === "1") writeFileSync(path, sheet);
    expect(readFileSync(path, "utf8")).toBe(sheet);
  });
});
