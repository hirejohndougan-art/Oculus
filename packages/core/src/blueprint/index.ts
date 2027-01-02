/**
 * Pages built with Blueprint's editor: their styles and drawing, safe in a browser (T-199, D-634).
 * Checking one is `validateBlueprint` in `@oculus/core`: it runs on the server.
 */
export { elementBlocks, pictureBlock, type ElementBlock } from "./blocks.js";
export { convertLayout, type ConvertTheme } from "./convert.js";
export { presetElements, type PresetElements, type PresetNode } from "./presets.js";
export {
  DEVICE_QUERIES,
  blueprintCss,
  blueprintCssParts,
  blueprintFonts,
  wrapperOf,
  type CssParts,
  type CssSite,
} from "./css.js";
export {
  PART_GROUNDS,
  checkElementsAccessibility,
  type ElementFinding,
  type ElementsForAccessibility,
} from "./accessibility.js";
export { customElementPaths, isThemeColor } from "./lock.js";
export {
  BLUEPRINT_ASSETS,
  blueprintBaseCss,
  blueprintFrameCss,
  blueprintThemeCss,
  type BlueprintTheme,
} from "./site-css.js";
export {
  headerMenus,
  hasMainMenu,
  isMainMenu,
  isSiteLink,
  withMainMenu,
  withSiteLink,
} from "./main-menu.js";
export {
  EXHIBIT_LAYOUTS,
  EXHIBIT_PAGES_WIDGET,
  STARTING_WORDS,
  STARTING_HEADER,
  firstPageTitle,
  isExhibitLayout,
  slugOf,
  startingFirstPage,
  startingMainPage,
  startingMenu,
  type ExhibitLayout,
  type StartingWords,
} from "./starting-exhibit.js";
export { drawBlueprint, iconSvg, type DrawnPicture, type DrawSite } from "./draw.js";
export {
  ALL_WIDGETS,
  EXHIBIT_HEADER_ELEMENTS,
  HEADER_ELEMENTS,
  HEADER_FOOTER_ELEMENTS,
  HEADER_WIDGETS,
  MENU_WIDGET,
  ownBlock,
  settingBlock,
} from "./oculus-widgets.js";
export { ICONS } from "./art.js";
export { PAGE_SOURCES_WIDGET, hasSources, pageSources } from "./draw-sources.js";
export { spotName } from "./draw-parts.js";
export type { PageName } from "./draw-parts.js";
export { DEVICES, type BlueprintDevice } from "./settings.js";
export { filled, widgetNameOf, widgetSettings } from "./settings.js";
export type * from "./types.js";
export { withoutBlanks } from "./empty.js";
export { pageElements } from "./walk.js";
export { THEME_FONTS, fontFaces, fontStack, type ThemeFont } from "../theme-color-roles.js";
