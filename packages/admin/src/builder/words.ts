/**
 * The page builder's own words (D-515), added to the admin's English when
 * the builder's chunk loads, and in the person's language when that isn't
 * English (S-467). Every builder module that shows words imports this one
 * first.
 */
import { EN_BUILDER } from "@oculus/core/builder-words";
import { LATE_WORDS, addScreenWords } from "../i18n";

addScreenWords(EN_BUILDER, LATE_WORDS);
