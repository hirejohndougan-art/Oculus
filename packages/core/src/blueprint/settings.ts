/** Which settings each widget has, and how they are read (T-199e). */
import { ALL_WIDGETS, settingBlock } from "./oculus-widgets.js";
import type { Condition, PageElement, Setting, Settings } from "./types.js";

/** The most entries a list setting takes. */
export const MAX_LIST_ENTRIES = 50;
/** The longest name an anchor has. */
export const MAX_SPOT = 60;

/** Blueprint's devices, at Oculus's own widths (D-247, D-634). */
export const DEVICES = Object.freeze(["desktop", "tablet", "mobile"] as const);
export type BlueprintDevice = (typeof DEVICES)[number];

/** Types that only show words in the editor and never hold a value. */
const WORDS_ONLY: ReadonlySet<string> = new Set(["heading", "notice"]);

export interface WidgetSettings {
  /** In the order their CSS is written. */
  readonly list: readonly Setting[];
  readonly byName: ReadonlyMap<string, Setting>;
  /** Every name a value may be stored under (`gap`, `gap_tablet`, `gap_mobile`). */
  readonly keys: ReadonlyMap<string, Setting>;
  readonly defaults: Settings;
}

export function settingKeys(setting: Setting): readonly string[] {
  if (!setting.responsive) return [setting.name];
  return DEVICES.map((d) => deviceKey(setting.name, d));
}

export function deviceKey(name: string, device: string): string {
  return device === "desktop" ? name : `${name}_${device}`;
}

export function describe(list: readonly Setting[]): WidgetSettings {
  const holds = list.filter((s) => !WORDS_ONLY.has(s.type));
  return {
    list: holds,
    byName: new Map(holds.map((s) => [s.name, s])),
    keys: new Map(holds.flatMap((s) => settingKeys(s).map((k) => [k, s] as const))),
    defaults: Object.freeze(
      Object.fromEntries(
        holds.filter((s) => s.default !== undefined).map((s) => [s.name, s.default]),
      ),
    ),
  };
}

const described = new Map<string, WidgetSettings>();

/** A widget's settings by its name (`section`, `heading` …), or undefined if there's no such widget. */
export function widgetSettings(name: string): WidgetSettings | undefined {
  const known = described.get(name);
  if (known) return known;
  const info = Object.hasOwn(ALL_WIDGETS, name) ? ALL_WIDGETS[name] : undefined;
  if (!info) return undefined;
  const made = describe(info.sections.flatMap((s) => settingBlock(s)?.controls ?? []));
  described.set(name, made);
  return made;
}

/** The name an element's settings are listed under. */
export function widgetNameOf(element: {
  readonly elType: string;
  readonly isInner?: unknown;
  readonly widgetType?: unknown;
}): string {
  if (element.elType === "section") return element.isInner ? "inner-section" : "section";
  if (element.elType === "widget") return String(element.widgetType);
  return element.elType;
}

/** An element's settings with the defaults filled in. */
export function filled(element: PageElement): Settings {
  return { ...widgetSettings(widgetNameOf(element))?.defaults, ...element.settings };
}

/** The value a condition compares: a size's number, "set" for a link or picture, else the value. */
function compared(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "object" || value === null) return "";
  if ("size" in value) return compared(value.size);
  return Object.keys(value).length === 0 ? "" : "set";
}

export function conditionMet(condition: Condition | undefined, settings: Settings): boolean {
  if (!condition) return true;
  return Object.entries(condition).every(([key, wants]) => {
    const not = key.endsWith("!");
    const actual = compared(settings[not ? key.slice(0, -1) : key]);
    const match = Array.isArray(wants) ? wants.includes(actual) : actual === wants;
    return not ? !match : match;
  });
}

/** The same as seen on one device: its own value, else the next larger device's. */
export function conditionMetOn(
  condition: Condition | undefined,
  settings: Settings,
  device: string,
): boolean {
  if (!condition || device === "desktop") return conditionMet(condition, settings);
  const view: Record<string, unknown> = { ...settings };
  for (const key of Object.keys(condition)) {
    const name = key.replace(/!$/, "");
    for (const d of device === "mobile" ? ["mobile", "tablet"] : ["tablet"]) {
      const own = settings[deviceKey(name, d)];
      if (own !== undefined && own !== "") {
        view[name] = own;
        break;
      }
    }
  }
  return conditionMet(condition, view);
}
