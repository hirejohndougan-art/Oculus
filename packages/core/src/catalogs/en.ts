/**
 * The whole English catalog (T-139a, D-387): the admin screens' words
 * (en-admin.ts, T-139a2) and everything else (en-base.ts). The admin does not
 * import this file: its first load has `EN_BASE` and fetches the admin words
 * with `loadEnglishAdmin()` (D-450), so the words stay out of its first load.
 * The server, the translation scripts and the tests use this whole catalog.
 */
import type { MessageCatalog } from "../messages.js";
import { EN_ADMIN } from "./en-admin.js";
import { EN_BASE } from "./en-base.js";
import { EN_READING } from "./en-reading.js";

export const EN: MessageCatalog = /*#__PURE__*/ Object.freeze(
  /*#__PURE__*/ Object.assign({}, EN_ADMIN, EN_BASE, EN_READING),
);
