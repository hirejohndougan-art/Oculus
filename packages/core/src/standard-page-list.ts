/**
 * The standard pages' list alone (T-205), for the admin, which can't load
 * the whole of core in a browser. It is kept in site-page-parts.ts.
 */
export {
  HIDEABLE_PAGE_KEYS,
  KEPT_PAGES,
  STANDARD_PAGES,
  hiddenPagesOf,
  isAlwaysThere,
  isHideablePageKey,
  keptPageAt,
  standardPage,
  type HideablePageKey,
  type KeptPage,
  type StandardPage,
  type StandardPageKey,
  type StandardPageKind,
} from "./site-page-parts.js";
export { certainElements, partsToMark } from "./standard-locks.js";
