/**
 * Loads the admin's English words before a test file runs (D-450): the admin
 * fetches them as a chunk of their own before its first screen
 * (`loadAdminEnglish()` in main.tsx), which tests that draw a screen skip.
 */
import { loadAdminEnglish } from "./i18n";

await loadAdminEnglish();

// Screens are fetched when they are opened (S-552), and in a test that means
// compiled then too: a test that waits for one gives it five seconds rather
// than one, so a busy computer fails nothing. What it waits for is the same.
if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/dom");
  configure({ asyncUtilTimeout: 5_000 });
}
