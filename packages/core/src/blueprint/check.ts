/**
 * Checks a page built with Blueprint's editor (T-199e, D-634) as strictly as
 * the rest of a site's design (D-247): an unknown element, setting or value
 * is refused by name, never dropped or mended, so nothing a person typed can
 * reach the page's CSS or markup except as text. Never throws.
 */
import { isRecordId } from "../record-id-pattern.js";
import { isPlainObject, issue, shown, textProblem, type Issue, type Validated } from "../issues.js";
import { checkRichText } from "../rich-text.js";
import { checkSiteMenuLink } from "../site-menus.js";
import { isAlwaysThere } from "../site-page-parts.js";
import { THEME_COLOR_ROLES, THEME_FONTS } from "../theme-color-roles.js";
import { ICON_NAMES } from "./data.js";
import {
  MAX_LIST_ENTRIES,
  MAX_SPOT,
  DEVICES,
  deviceKey,
  describe,
  widgetNameOf,
  widgetSettings,
  type WidgetSettings,
} from "./settings.js";
import type { BlueprintPage, Setting, Settings } from "./types.js";
import { routePoints } from "../map-tiles.js";

export { MAX_LIST_ENTRIES };

export const MAX_PAGE_SECTIONS = 40;
export const MAX_SECTION_COLUMNS = 6;
export const MAX_CHILD_ELEMENTS = 50;
export const MAX_BOX_LEVELS = 3;
export const MAX_PAGE_ELEMENTS = 300;
const MAX_TEXT = 500;
const MAX_LONG_TEXT = 5000;
/** No size, position or time on a page needs more than this. */
const MAX_NUMBER = 10_000;

/** Blueprint makes 7 letters and digits; T-131's builder made up to 16. */
const ID = /^[a-zA-Z0-9]{1,16}$/;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** `rgba(0, 0, 0, .5)`: what the colour picker writes for a see-through colour. */
const RGBA = /^rgba?\(\s*\d{1,3}\s*(?:,\s*\d{1,3}\s*){2}(?:,\s*(?:0|1|0?\.\d{1,4}|1\.0+)\s*)?\)$/;
/** `1fr 2fr`, `repeat(auto-fit, minmax(220px, 1fr))`: sizes and the three grid functions, no more. */
const TRACK = String.raw`(?:\d{1,4}(?:\.\d{1,3})?(?:fr|px|rem|em|%|vw)|auto|min-content|max-content|0)`;
const MINMAX = String.raw`(?:${TRACK}|minmax\(\s*${TRACK}\s*,\s*${TRACK}\s*\)|fit-content\(\s*${TRACK}\s*\))`;
const REPEAT = String.raw`(?:${MINMAX}|repeat\(\s*(?:\d{1,2}|auto-fit|auto-fill)\s*,\s*${MINMAX}(?:\s+${MINMAX}){0,11}\s*\))`;
const TRACKS = new RegExp(`^${REPEAT}(?:\\s+${REPEAT}){0,23}$`);

export function isBlueprintColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.startsWith("globals/"))
    return (THEME_COLOR_ROLES as readonly string[]).includes(value.slice(8));
  return HEX.test(value) || RGBA.test(value) || value === "transparent" || value === "currentcolor";
}

type Path = (string | number)[];

const FONT_IDS: ReadonlySet<string> = new Set(THEME_FONTS);
const oneOf = (values: readonly string[]) => (v: unknown) =>
  v === "" || (typeof v === "string" && values.includes(v));
const POSITIONS = [
  "center center",
  "center left",
  "center right",
  "top center",
  "top left",
  "top right",
  "bottom center",
  "bottom left",
  "bottom right",
];
const isNumber = (v: unknown, min = -MAX_NUMBER, max = MAX_NUMBER): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const numberOrEmpty = (min: number, max: number) => (v: unknown) =>
  v === "" || isNumber(v, min, max);

function onlyKnown(value: object, known: readonly string[]): boolean {
  return Object.keys(value).every((k) => known.includes(k));
}

const slider =
  (units: readonly string[], min = -MAX_NUMBER) =>
  (v: unknown) =>
    isPlainObject(v) &&
    onlyKnown(v, ["size", "unit"]) &&
    (v.size === "" || isNumber(v.size, min)) &&
    (v.unit === undefined || (typeof v.unit === "string" && units.includes(v.unit)));

const SIDES = ["top", "right", "bottom", "left"];
const dimensions = (units: readonly string[], min: number) => (v: unknown) =>
  isPlainObject(v) &&
  onlyKnown(v, [...SIDES, "unit", "linked"]) &&
  SIDES.every((s) => v[s] === undefined || v[s] === "" || isNumber(v[s], min)) &&
  (v.unit === undefined || (typeof v.unit === "string" && units.includes(v.unit))) &&
  (v.linked === undefined || typeof v.linked === "boolean");

const colorOrEmpty = (v: unknown) => v === "" || isBlueprintColor(v);

function picture(v: unknown): boolean {
  if (!isPlainObject(v) || !onlyKnown(v, ["recordId", "mediaId", "alt", "source", "entry"]))
    return false;
  if ((v.recordId === undefined) === (v.mediaId === undefined)) return false;
  if (!isRecordId(v.recordId ?? v.mediaId)) return false;
  return [v.alt, v.source, v.entry].every((said) => said === undefined || isText(said, MAX_TEXT));
}

function isText(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length <= max && textProblem(v) === undefined;
}

type Part = (v: unknown) => boolean;
const perDevice = (parts: Record<string, Part>): Record<string, Part> =>
  Object.fromEntries(
    Object.entries(parts).flatMap(([k, p]) => DEVICES.map((d) => [deviceKey(k, d), p])),
  );

/** What each grouped setting may hold: the same choices Blueprint's editor offers. */
const GROUPS: Readonly<Record<string, Readonly<Record<string, Part>>>> = {
  typography: {
    global: oneOf(["heading", "body", "mono"]),
    family: (v) => v === "" || (typeof v === "string" && FONT_IDS.has(v)),
    weight: (v) =>
      v === "" || ["300", "400", "500", "600", "700", "800", "900"].includes(String(v)),
    transform: oneOf(["uppercase", "lowercase", "capitalize", "none"]),
    style: oneOf(["normal", "italic", "oblique"]),
    decoration: oneOf(["none", "underline", "overline", "line-through"]),
    ...perDevice({
      size: slider(["px", "em", "rem", "vw"], 0),
      line_height: slider(["", "px", "em"], 0),
      letter_spacing: slider(["px", "em"]),
      word_spacing: slider(["px", "em"]),
    }),
  },
  background: {
    type: oneOf(["classic", "gradient"]),
    color: colorOrEmpty,
    image: picture,
    ...perDevice({
      position: oneOf(POSITIONS),
      repeat: oneOf(["no-repeat", "repeat", "repeat-x", "repeat-y"]),
      size: oneOf(["cover", "contain", "auto", "custom"]),
      size_width: slider(["%", "px", "vw"], 0),
    }),
    grad_color: colorOrEmpty,
    grad_color_b: colorOrEmpty,
    grad_stop: numberOrEmpty(0, 100),
    grad_stop_b: numberOrEmpty(0, 100),
    grad_type: oneOf(["linear", "radial"]),
    grad_angle: numberOrEmpty(0, 360),
    grad_position: oneOf(POSITIONS),
  },
  border: {
    style: oneOf(["none", "solid", "dashed", "dotted", "double", "groove"]),
    color: colorOrEmpty,
    ...perDevice({ width: dimensions(["px", "em"], 0) }),
  },
  box_shadow: {
    color: colorOrEmpty,
    h: numberOrEmpty(-500, 500),
    v: numberOrEmpty(-500, 500),
    blur: numberOrEmpty(0, 500),
    spread: numberOrEmpty(-500, 500),
    inset: (v) => v === "" || v === "yes" || typeof v === "boolean",
  },
  text_shadow: {
    color: colorOrEmpty,
    h: numberOrEmpty(-500, 500),
    v: numberOrEmpty(-500, 500),
    blur: numberOrEmpty(0, 500),
  },
  css_filters: {
    blur: numberOrEmpty(0, 100),
    brightness: numberOrEmpty(0, 1000),
    contrast: numberOrEmpty(0, 1000),
    saturate: numberOrEmpty(0, 1000),
    hue: numberOrEmpty(-360, 360),
    grayscale: numberOrEmpty(0, 100),
    sepia: numberOrEmpty(0, 100),
    invert: numberOrEmpty(0, 100),
  },
};

const named = (setting: Setting): string => setting.label ?? setting.name;

/** How a page's surroundings check what isn't Blueprint's: its blocks, and which widgets go here. */
export interface CheckOptions {
  /** Checks an `oculus-block`'s block, adding what's wrong (site-pages.ts passes its own). */
  readonly checkBlock?: (value: unknown, path: (string | number)[], issues: Issue[]) => unknown;
  /** Why a widget can't go here, if it can't. */
  readonly refuse?: (widgetType: string) => string | undefined;
}

function checkValue(
  setting: Setting,
  value: unknown,
  path: Path,
  issues: Issue[],
  options: CheckOptions,
): void {
  const refuse = (message: string): void => {
    issues.push(issue(path, "invalid_value", `${named(setting)}: ${message}`));
  };
  switch (setting.type) {
    case "text":
    case "textarea": {
      const max = setting.type === "text" ? MAX_TEXT : MAX_LONG_TEXT;
      if (!isText(value, max)) {
        refuse(`text of at most ${String(max)} characters.`);
        return;
      }
      if (setting.selectors && value !== "" && !TRACKS.test(value)) {
        refuse("sizes such as 1fr 2fr or repeat(3, 1fr).");
        return;
      }
      return;
    }
    case "route":
      if (routePoints(value) === undefined) refuse("a route drawn on the map.");
      return;
    case "hidden":
      if (setting.name === "_column_size") {
        if (!isNumber(value, 1, 100)) refuse("a width from 1 to 100.");
      } else if (setting.name === "_title") {
        if (!isText(value, MAX_TEXT)) refuse(`text of at most ${String(MAX_TEXT)} characters.`);
      } else if (value !== "" && value !== "yes") refuse('"yes" or nothing.');
      return;
    case "structure":
      if (typeof value !== "string" || !/^\d{0,8}$/.test(value))
        refuse("a column layout's number.");
      return;
    case "select":
    case "choose":
      if (
        value !== "" &&
        !(
          typeof value === "string" &&
          (Object.hasOwn(setting.options ?? {}, value) ||
            (setting.also !== undefined && new RegExp(setting.also).test(value)))
        )
      )
        refuse(`${shown(value)} isn't one of its choices.`);
      return;
    case "icon":
      if (value !== "" && !(typeof value === "string" && ICON_NAMES.includes(value)))
        refuse(`there's no icon called ${shown(value)}.`);
      return;
    case "switch":
      if (value !== "" && value !== "yes") refuse('"yes" or nothing.');
      return;
    case "number": {
      const min = setting.min ?? -MAX_NUMBER;
      const max = setting.max ?? MAX_NUMBER;
      if (value !== "" && !isNumber(value, min, max))
        refuse(`a number from ${String(min)} to ${String(max)}.`);
      return;
    }
    case "color":
      if (!colorOrEmpty(value)) refuse("a theme colour, or one such as #1f4d3f.");
      return;
    case "slider":
      if (!slider(setting.units ?? ["px"])(value))
        refuse(
          `a size in ${(setting.units ?? ["px"]).map((u) => u || "plain numbers").join(", ")}.`,
        );
      return;
    case "dimensions":
      if (!dimensions(setting.units ?? ["px"], setting.allow_negative ? -MAX_NUMBER : 0)(value))
        refuse("a size for each side.");
      return;
    case "url":
      checkLinkValue(value, path, issues, refuse);
      return;
    case "media":
      if (!picture(value)) refuse("a record's picture or one of the site's, by its ID.");
      return;
    case "wysiwyg":
      if (!(Array.isArray(value) && value.length === 0)) checkRichText(value, path, issues);
      return;
    case "repeater":
      checkEntries(setting, value, path, issues, refuse, options);
      return;
    case "block":
      if (options.checkBlock) options.checkBlock(value, path, issues);
      else refuse("this can't be used here.");
      return;
    case "heading":
    case "notice": {
      refuse("holds no value.");
      return;
    }
    default: {
      const parts = GROUPS[setting.type] ?? {};
      if (!isPlainObject(value)) {
        refuse("its parts, such as { color }.");
        return;
      }
      for (const [key, part] of Object.entries(value)) {
        const ok = Object.hasOwn(parts, key) ? parts[key] : undefined;
        if (!ok)
          issues.push(issue([...path, key], "unknown_key", `${named(setting)} has no "${key}".`));
        else if (!ok(part))
          issues.push(
            issue(
              [...path, key],
              "invalid_value",
              `${named(setting)}: ${shown(part)} isn't allowed for "${key}".`,
            ),
          );
      }
    }
  }
}

function checkLinkValue(
  value: unknown,
  path: Path,
  issues: Issue[],
  refuse: (message: string) => void,
): void {
  if (!isPlainObject(value) || !onlyKnown(value, ["link", "spot", "external"])) {
    refuse("a link to a page, a record, a search or a web address.");
    return;
  }
  if (value.spot !== undefined) {
    const good =
      typeof value.spot === "string" &&
      value.spot.length <= MAX_SPOT &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.spot);
    if (!good || value.link !== undefined || value.external !== undefined)
      refuse("an anchor's name (small letters, numbers and dashes), and nothing else.");
    return;
  }
  const link = checkSiteMenuLink(value.link, [...path, "link"], issues);
  // A page a site may hide is linked from its menu, which leaves it out then.
  if (link?.type === "standard" && !isAlwaysThere(link.page))
    refuse("a link to a page every site has, such as Browse or Search.");
  if (value.external !== undefined && value.external !== true)
    issues.push(issue([...path, "external"], "invalid_value", "A new tab is true, or left out."));
}

const entrySettings = new WeakMap<Setting, WidgetSettings>();

function checkEntries(
  setting: Setting,
  value: unknown,
  path: Path,
  issues: Issue[],
  refuse: (message: string) => void,
  options: CheckOptions,
): void {
  if (!Array.isArray(value) || value.length > MAX_LIST_ENTRIES) {
    refuse(`a list of at most ${String(MAX_LIST_ENTRIES)}.`);
    return;
  }
  let fields = entrySettings.get(setting);
  if (!fields) entrySettings.set(setting, (fields = describe(setting.fields ?? [])));
  const ids = new Set<unknown>();
  value.forEach((entry: unknown, i) => {
    const at = [...path, i];
    if (!isPlainObject(entry)) {
      issues.push(issue(at, "not_an_object", `${named(setting)}: each entry is an object.`));
      return;
    }
    const { _id: id, ...rest } = entry;
    if (typeof id !== "string" || !ID.test(id) || ids.has(id))
      issues.push(issue([...at, "_id"], "invalid_id", "Each entry has an ID of its own."));
    ids.add(id);
    checkSettings(fields, rest, at, issues, named(setting), options);
  });
}

function checkSettings(
  known: WidgetSettings,
  settings: Settings,
  path: Path,
  issues: Issue[],
  owner: string,
  options: CheckOptions,
): void {
  for (const [key, value] of Object.entries(settings)) {
    const setting = known.keys.get(key);
    if (!setting) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't a setting of ${owner}.`));
    } else checkValue(setting, value, [...path, key], issues, options);
  }
}

/** What each kind of element may hold. */
const HOLDS: Readonly<Record<string, readonly string[]>> = {
  page: ["section", "container"],
  section: ["column"],
  "inner-section": ["column"],
  column: ["widget", "section", "container"],
  "inner-column": ["widget", "container"],
  container: ["widget", "container"],
};

interface Walk {
  readonly issues: Issue[];
  readonly ids: Set<string>;
  readonly options: CheckOptions;
  count: number;
}

function checkElements(
  value: unknown,
  parent: string,
  boxes: number,
  path: Path,
  walk: Walk,
): void {
  const { issues } = walk;
  const max =
    parent === "page"
      ? MAX_PAGE_SECTIONS
      : parent === "section" || parent === "inner-section"
        ? MAX_SECTION_COLUMNS
        : MAX_CHILD_ELEMENTS;
  if (!Array.isArray(value) || value.length > max) {
    issues.push(issue(path, "invalid_elements", `This holds a list of at most ${String(max)}.`));
    return;
  }
  value.forEach((element: unknown, i) => {
    checkElement(element, parent, boxes, [...path, i], walk);
  });
}

function checkElement(value: unknown, parent: string, boxes: number, at: Path, walk: Walk): void {
  const { issues } = walk;
  walk.count += 1;
  if (walk.count > MAX_PAGE_ELEMENTS) {
    if (walk.count === MAX_PAGE_ELEMENTS + 1)
      issues.push(
        issue(
          [],
          "too_many_elements",
          `A page holds at most ${String(MAX_PAGE_ELEMENTS)} elements.`,
        ),
      );
    return;
  }
  if (!isPlainObject(value)) {
    issues.push(issue(at, "not_an_object", "An element is { id, elType, settings, elements }."));
    return;
  }
  const type = value.elType;
  if (typeof type !== "string" || !HOLDS[parent]?.includes(type)) {
    issues.push(issue([...at, "elType"], "wrong_place", `${shown(type)} can't go here.`));
    return;
  }
  const inner = type === "section" && parent !== "page";
  const keys = ["id", "elType", "settings"];
  if (type === "widget") keys.push("widgetType");
  else keys.push("elements");
  if (inner) keys.push("isInner");
  for (const key of Object.keys(value))
    if (!keys.includes(key))
      issues.push(issue([...at, key], "unknown_key", `"${key}" isn't part of an element.`));
  if (inner && value.isInner !== true)
    issues.push(
      issue([...at, "isInner"], "invalid_value", "A section in a column is an inner one."),
    );
  if (typeof value.id !== "string" || !ID.test(value.id) || walk.ids.has(value.id))
    issues.push(issue([...at, "id"], "invalid_id", "Every element has an ID of its own."));
  else walk.ids.add(value.id);

  const name = widgetNameOf({ elType: type, isInner: inner, widgetType: value.widgetType });
  const known =
    type === "widget" && ["section", "inner-section", "column", "container"].includes(name)
      ? undefined
      : widgetSettings(name);
  if (!known) {
    issues.push(
      issue(
        [...at, "widgetType"],
        "unknown_widget",
        `There's no widget called ${shown(value.widgetType)}.`,
      ),
    );
    return;
  }
  const why = type === "widget" ? walk.options.refuse?.(name) : undefined;
  if (why !== undefined) {
    issues.push(issue([...at, "widgetType"], "not_here", why));
    return;
  }
  if (isPlainObject(value.settings))
    checkSettings(known, value.settings, [...at, "settings"], issues, `a ${name}`, walk.options);
  else issues.push(issue([...at, "settings"], "not_an_object", "Settings are { name: value }."));

  if (type === "widget") return;
  if (type === "container" && boxes >= MAX_BOX_LEVELS) {
    issues.push(issue(at, "too_deep", `Boxes nest at most ${String(MAX_BOX_LEVELS)} deep.`));
    return;
  }
  const holds =
    type === "column" && parent === "inner-section"
      ? "inner-column"
      : inner
        ? "inner-section"
        : type;
  checkElements(
    value.elements,
    holds,
    type === "container" ? boxes + 1 : boxes,
    [...at, "elements"],
    walk,
  );
}

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Checks a whole page (untrusted): a frozen copy, or everything wrong with it. */
export function checkBlueprintPage(
  input: unknown,
  options: CheckOptions = {},
): Validated<BlueprintPage> {
  const issues: Issue[] = [];
  if (!isPlainObject(input))
    return {
      ok: false,
      issues: [issue([], "not_an_object", "A builder page is { v: 1, elements }.")],
    };
  for (const key of Object.keys(input))
    if (key !== "v" && key !== "elements")
      issues.push(issue([key], "unknown_key", `"${key}" isn't part of a builder page.`));
  if (input.v !== 1)
    issues.push(issue(["v"], "unknown_version", "This page was made by a newer Oculus."));
  checkElements(input.elements, "page", 0, ["elements"], {
    issues,
    ids: new Set(),
    options,
    count: 0,
  });
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: freeze(structuredClone(input)) as unknown as BlueprintPage };
}
