// Words still to be written, before an exhibit is published (S-3240).
import { expect, it } from "vitest";
import "../builder/words";
import { t } from "../i18n";
import { pieceOf } from "../builder/blueprint/plain-parts";
import { startingWords } from "./startingWords";
import { stillToWrite } from "./stillToWrite";

it("finds the words a new page or a new part starts with, and not someone's own brackets", () => {
  expect(stillToWrite({ blueprint: { elements: [pieceOf("words")] } })).toBe(true);
  expect(stillToWrite({ blueprint: { elements: [pieceOf("timeline")] } })).toBe(true);
  expect(stillToWrite({ words: `<p>${t("builder.plain.start.photo")}</p>` })).toBe(true);
  expect(JSON.stringify(startingWords())).toContain("[");
  expect(stillToWrite({ all: startingWords() })).toBe(true);
  expect(stillToWrite({ words: "<p>The depot [demolished 1970] stood here.</p>" })).toBe(false);
  expect(stillToWrite({})).toBe(false);
});
