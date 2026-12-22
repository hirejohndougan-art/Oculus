/**
 * The ADA lock on a page of Blueprint's editor (D-247, D-634): while a
 * site's Advanced design is off, colours come from the theme and fonts are
 * the theme's own, so contrast and reading stay what the theme was checked
 * for.
 */
import { colorCss } from "./css.js";
import { describe, widgetNameOf, widgetSettings, type WidgetSettings } from "./settings.js";
import type { PageElement, Setting, Settings } from "./types.js";

type Path = readonly (string | number)[];

/** A theme colour, or none of its own. */
export function isThemeColor(value: unknown): boolean {
  const css = colorCss(value);
  return css === "" || css.startsWith("var(") || css === "transparent" || css === "currentcolor";
}

function customParts(setting: Setting, value: unknown): readonly string[] | undefined {
  if (setting.type === "color") return isThemeColor(value) ? undefined : [];
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const parts = value as Settings;
  // A shadow's colour is no part of what is read.
  if (setting.type === "typography") return parts.family ? ["family"] : undefined;
  if (setting.type === "background" || setting.type === "border") {
    const key = ["color", "grad_color", "grad_color_b"].find((k) => !isThemeColor(parts[k]));
    return key === undefined ? undefined : [key];
  }
  return undefined;
}

function customIn(known: WidgetSettings, settings: Settings, at: Path): Path[] {
  return Object.entries(settings).flatMap(([key, value]): Path[] => {
    const setting = known.keys.get(key);
    if (!setting) return [];
    if (setting.type === "repeater" && Array.isArray(value)) {
      const fields = describe(setting.fields ?? []);
      return value.flatMap((entry: Settings, i) => customIn(fields, entry, [...at, key, i]));
    }
    const part = customParts(setting, value);
    return part === undefined ? [] : [[...at, key, ...part]];
  });
}

/** Where a page uses a colour or font outside the theme, from its `elements`. */
export function customElementPaths(elements: readonly PageElement[]): readonly Path[] {
  const visit = (element: PageElement, at: Path): Path[] => {
    const known = widgetSettings(widgetNameOf(element));
    return [
      ...(known ? customIn(known, element.settings, [...at, "settings"]) : []),
      ...(element.elType === "widget"
        ? []
        : element.elements.flatMap((e, i) => visit(e, [...at, "elements", i]))),
    ];
  };
  return elements.flatMap((e, i) => visit(e, [i]));
}
