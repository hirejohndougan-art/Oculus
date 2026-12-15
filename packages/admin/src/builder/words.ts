/**
 * The page builder's own words (D-515), added to the admin's English when
 * the builder's chunk loads. Every builder module that shows words imports
 * this one first.
 */
import { EN_BUILDER } from "@oculus/core/builder-words";
import { addEnglishWords } from "../i18n";

addEnglishWords(EN_BUILDER);
