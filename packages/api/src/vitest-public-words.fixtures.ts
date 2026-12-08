/**
 * Loads the public pages' words before a test file runs (T-139a3): the pages
 * show them through `pt()`, which the server fills with `loadPublicWords()`
 * where it makes its first page. Tests that call a page function directly
 * have no server, so this does it for them (not for the admin's jsdom tests).
 */
import { loadPublicWords } from "./public-words.js";

if (!("window" in globalThis)) {
  await loadPublicWords();
  await loadPublicWords("es");
}
