/**
 * What a page built with Blueprint's editor is made of (T-199e, D-634):
 * `blueprint: { v: 1, elements }` on a page, in Blueprint's own shape and
 * with its setting names, so its editor reads and writes it unchanged but
 * for the three values Oculus keeps its own way: formatted text (never
 * HTML), links (by page or record) and pictures (by record or site picture).
 */
import type { RichBlock } from "../rich-text.js";
import type { SiteMenuLink } from "../site-menus.js";

export type SettingType =
  | "text"
  | "textarea"
  | "wysiwyg"
  | "select"
  | "choose"
  | "icon"
  | "hidden"
  | "structure"
  | "number"
  | "switch"
  | "color"
  | "slider"
  | "dimensions"
  | "url"
  | "media"
  | "repeater"
  | "typography"
  | "background"
  | "border"
  | "box_shadow"
  | "text_shadow"
  | "css_filters"
  /** A block of the simple editor or T-131's builder, whole (`oculus-block`). */
  | "block"
  /** A tour's route line, drawn on its map (T-214). */
  | "route"
  | "heading"
  | "notice";

/** `{ setting: value }`, `{ setting: [values] }` or `{ "setting!": value }`. */
export type Condition = Readonly<Record<string, string | readonly string[]>>;

export interface Setting {
  readonly name: string;
  readonly type: SettingType;
  readonly label?: string;
  readonly description?: string;
  readonly placeholder?: string;
  readonly default?: unknown;
  readonly options?: Readonly<Record<string, unknown>>;
  /** What a value may look like besides its options: the site's own choices (its secondary menus). */
  readonly also?: string;
  /** Selector to declaration; `{{WRAPPER}}`, `{{CURRENT_ITEM}}` and the value's tokens are filled in. */
  readonly selectors?: Readonly<Record<string, string>>;
  readonly selectors_dictionary?: Readonly<Record<string, string>>;
  /** Where a group (typography, background …) applies. */
  readonly selector?: string;
  readonly condition?: Condition;
  /** Only hides the setting in the editor. */
  readonly ui_condition?: Condition;
  readonly responsive?: boolean;
  readonly units?: readonly string[];
  readonly range?: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** Caps for smaller devices that have no value of their own. */
  readonly steps?: Readonly<Record<string, number>>;
  readonly rows?: number;
  readonly allow_negative?: boolean;
  readonly title_field?: string;
  readonly state?: string;
  readonly fields?: readonly Setting[];
}

export interface SettingBlock {
  readonly id: string;
  readonly tab: string;
  readonly label: string;
  readonly condition?: Condition;
  readonly controls: readonly Setting[];
}

export interface WidgetInfo {
  readonly title: string;
  readonly icon: string;
  readonly type: string;
  readonly categories: readonly string[];
  readonly keywords: readonly string[];
  readonly show: boolean;
  readonly sections: readonly string[];
}

export type Settings = Readonly<Record<string, unknown>>;

export interface LinkValue {
  /** As a menu's: a page, a record …, or one of the standard pages (S-3720). */
  readonly link?: SiteMenuLink;
  /** In place of `link`: a spot on the same page, by its anchor's name. */
  readonly spot?: string;
  /** Opens in a new tab. */
  readonly external?: true;
}

/** A record's image or one of the site's own pictures, with its description. */
export type PictureValue = (
  | { readonly recordId: string; readonly mediaId?: undefined }
  | { readonly mediaId: string; readonly recordId?: undefined }
) & {
  readonly alt?: string;
  /** The line under it saying where it is from (S-2750). Left out: the site picture's own citation, if any. */
  readonly source?: string;
  /** Its entry in the page's sources, in place of the picture's own. */
  readonly entry?: string;
};

export type TextValue = readonly RichBlock[];

export interface SectionElement {
  readonly id: string;
  readonly elType: "section";
  readonly isInner?: true;
  readonly settings: Settings;
  readonly elements: readonly ColumnElement[];
}
export interface ColumnElement {
  readonly id: string;
  readonly elType: "column";
  readonly settings: Settings;
  readonly elements: readonly (WidgetElement | BoxElement | SectionElement)[];
}
export interface BoxElement {
  readonly id: string;
  readonly elType: "container";
  readonly settings: Settings;
  readonly elements: readonly (WidgetElement | BoxElement)[];
}
export interface WidgetElement {
  readonly id: string;
  readonly elType: "widget";
  readonly widgetType: string;
  readonly settings: Settings;
}
export type PageElement = SectionElement | ColumnElement | BoxElement | WidgetElement;

export interface BlueprintPage {
  readonly v: 1;
  readonly elements: readonly (SectionElement | BoxElement)[];
}
