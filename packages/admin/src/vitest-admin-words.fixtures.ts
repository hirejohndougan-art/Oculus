/**
 * Loads the admin's English words before a test file runs (D-450): the admin
 * fetches them as a chunk of their own before its first screen
 * (`loadAdminEnglish()` in main.tsx), which tests that draw a screen skip.
 */
import { loadAdminEnglish } from "./i18n";

await loadAdminEnglish();
