/**
 * Data-only widget and section packs (T-123b, D-283, D-518): one JSON file
 * of ready-made sections and widgets ("presets") for the page builder,
 * built only from the builder's own widgets and the theme's tokens, and
 * checked whole before install. Nothing in a pack can run code or fetch
 * anything: it is data in the layout document's closed vocabulary (T-131b),
 * with no markup, no style strings, no addresses and no IDs into anyone's
 * data, and the public pages draw it with Oculus's own renderers.
 *
 * The check, in order (D-283):
 * 1. the file read as plain data within `MAX_PACK_FILE_LENGTH` characters;
 * 2. `format` and `formatVersion` first (another kind of file, or a newer
 *    format, gets only that reason), then every key known;
 * 3. each preset's subtree scanned for what a pack may never hold (an HTML
 *    or style string, a URL, an ID, a link other than the placeholder, a
 *    global block, Advanced design values);
 * 4. each preset through the layout document's own check (the check a page
 *    goes through before it is saved), with its empty address slots filled
 *    by fixed placeholders only for that check;
 * 5. each preset through the accessibility check (T-131e) drawn with the
 *    default theme (Reading Room), locked: a serious finding refuses the
 *    pack, minor ones come back as warnings.
 * A pack is refused whole, never partly accepted.
 *
 * Pure and total: never throws, never reads anything but its input.
 */
import { checkLayoutAccessibility } from "./builder-accessibility.js";
import {
  checkLayout,
  customValuePaths,
  type SectionNode,
  type WidgetNode,
} from "./builder-layout.js";
import { isPlainObject, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData, type JsonValue, type ReadLimits } from "./plain-data.js";
import type { AccessibilityFinding } from "./site-accessibility.js";
import { checkBlock } from "./site-pages.js";
import { DEFAULT_STARTER_THEME_KEY, starterTheme } from "./starter-themes.js";
import { THEME_LICENSES } from "./themes.js";

export const PACK_FORMAT = "oculus-pack";
export const PACK_FORMAT_VERSION = 1;
/**
 * The layout document's format this Oculus draws (T-131b has had one so
 * far). A pack names the oldest it was made for; a later one is refused as
 * made for a newer Oculus.
 */
export const LAYOUT_FORMAT_VERSION = 1;
/** The most presets one pack holds (D-283). */
export const MAX_PACK_PRESETS = 50;
/** The largest pack file accepted, in UTF-16 units of its JSON text (D-283). */
export const MAX_PACK_FILE_LENGTH = 262_144;
export const PRESET_KINDS = Object.freeze(["section", "widget"] as const);
export type PresetKind = (typeof PRESET_KINDS)[number];

/** One ready-made section or widget. */
export interface PackPreset {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
  readonly kind: PresetKind;
  /** A section node, or a widget node, as the layout document stores it (address slots empty). */
  readonly node: SectionNode | WidgetNode;
}

export interface Pack {
  readonly format: typeof PACK_FORMAT;
  readonly formatVersion: typeof PACK_FORMAT_VERSION;
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly license: (typeof THEME_LICENSES)[number];
  readonly layoutFormat: number;
  readonly presets: readonly PackPreset[];
}

/** A pack that passed, with the accessibility check's minor findings to show at install. */
export interface CheckedPack {
  readonly pack: Pack;
  readonly warnings: readonly AccessibilityFinding[];
}

const READ_LIMITS: ReadLimits = {
  // pack › presets › preset › node › (section › column › box³ › widget › settings › list › item › link)
  maxDepth: 40,
  maxValues: 100_000,
  maxStringLength: 5000,
  maxKeyLength: 40,
  maxTotalChars: MAX_PACK_FILE_LENGTH,
};

const KEY_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
const VERSION_PATTERN = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
/** Letters, digits, spaces and plain punctuation: no markup, no control or format characters (D-132). */
const PLAIN_TEXT = /^[\p{L}\p{M}\p{N}\p{Zs}.,;:!?'’"“”()&/–—-]+$/u;

const TOP_KEYS = [
  "format",
  "formatVersion",
  "key",
  "name",
  "version",
  "description",
  "license",
  "layoutFormat",
  "presets",
] as const;
const PRESET_KEYS = ["key", "name", "description", "kind", "node"] as const;

// ---------------------------------------------------------------- what a pack never holds

/**
 * The settings that hold an address or an ID into a site's data: in a pack
 * each is the empty string, and the site manager fills it after inserting
 * the preset (D-283, D-518).
 */
export const PACK_ADDRESS_SLOTS: ReadonlySet<string> = new Set(["recordId", "mediaId", "videoId"]);
/** Keys that are markup, styling or script by name, refused wherever they appear. */
const MARKUP_KEYS = /^(?:html|innerhtml|css|class|classname|script|src|href|srcset|on[a-z]+)$/i;
/** The menus' link kinds other than the home page (site-menus.ts `MenuLink`): never in a pack. */
const LINK_TYPES: ReadonlySet<string> = new Set(["record", "search", "page", "url"]);
const LINK_MESSAGE =
  'A link in a pack is only the placeholder { "type": "home" }: the site manager chooses where it goes after inserting the preset.';
/** A link in a pack is only this placeholder (the site's home), changed after inserting. */
export const PLACEHOLDER_LINK = Object.freeze({ type: "home" as const });

const UUID_LIKE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const URL_LIKE =
  /(?:^|[^\p{L}\p{N}])(?:[a-z][a-z0-9+.-]{1,20}:\/\/|\/\/[^\s/]|www\.[^\s.]+\.)|(?:^|\s)(?:javascript|data|vbscript|mailto|tel|blob|file|ftp)\s*:|^\s*\/[^\s/]/iu;
const HTML_LIKE = /<\s*[a-z!/?]|&#?[a-z0-9]{2,8};/i;
const CSS_LIKE =
  /url\s*\(|expression\s*\(|@import|\b(?:color|background(?:-[a-z]+)?|position|display|font(?:-[a-z]+)?|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|width|height|border(?:-[a-z]+)?|z-index|opacity|transform|content|visibility)\s*:\s*[^;]{1,80};/i;

function scanString(value: string, path: (string | number)[], issues: IssueList): void {
  if (UUID_LIKE.test(value)) {
    issues.add(
      path,
      "id_in_pack",
      "A pack can't hold an ID: an ID points into someone's own records, files or sites.",
    );
  } else if (URL_LIKE.test(value)) {
    issues.add(
      path,
      "url_in_pack",
      "A pack can't hold a web address of any kind; the site manager adds links after inserting the preset.",
    );
  } else if (HTML_LIKE.test(value)) {
    issues.add(path, "html_in_pack", "A pack can't hold HTML: text is plain words only.");
  } else if (CSS_LIKE.test(value)) {
    issues.add(
      path,
      "style_string_in_pack",
      "A pack can't hold CSS or style text: styles are the theme's tokens only.",
    );
  }
}

/** Walks a preset's raw subtree for what D-283 leaves out of every pack. */
function scanPreset(value: JsonValue, path: (string | number)[], issues: IssueList): void {
  if (issues.full) return;
  if (typeof value === "string") {
    scanString(value, path, issues);
    return;
  }
  if (Array.isArray(value)) {
    (value as readonly JsonValue[]).forEach((v, i) => {
      scanPreset(v, [...path, i], issues);
    });
    return;
  }
  if (value === null || typeof value !== "object") return;
  const object = value as Readonly<Record<string, JsonValue>>;
  // A link wherever it is (a button's, a hero's, a video's transcript, a rich-text run's).
  if (typeof object.type === "string" && LINK_TYPES.has(object.type)) {
    issues.add(path, "link_in_pack", LINK_MESSAGE);
    return;
  }
  if (object.kind === "widget" && object.widget === "global") {
    issues.add(
      [...path, "widget"],
      "global_in_pack",
      "A pack can't place a site's global block: it names one of that site's own blocks.",
    );
  }
  for (const [key, v] of Object.entries(object)) {
    const at = [...path, key];
    if (MARKUP_KEYS.test(key)) {
      issues.add(at, "markup_in_pack", `A pack can't hold "${key}": no markup, styles or scripts.`);
      continue;
    }
    if (PACK_ADDRESS_SLOTS.has(key)) {
      if (v !== "") {
        issues.add(
          at,
          "address_in_pack",
          `"${key}" is left empty ("") in a pack: the site manager chooses it after inserting the preset.`,
        );
      }
      continue;
    }
    if (key === "link") {
      if (!isPlainObject(v) || Object.keys(v).length !== 1 || v.type !== "home") {
        issues.add(at, "link_in_pack", LINK_MESSAGE);
      }
      continue;
    }
    scanPreset(v, at, issues);
  }
}

// ---------------------------------------------------------------- the layout check

/** Fixed stand-ins for the empty address slots, used only while the layout check runs. */
const placeholderId = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const PLACEHOLDER_VIDEO: Readonly<Record<string, string>> = {
  youtube: "AAAAAAAAAAA",
  vimeo: "1",
};

/** `count`: how many so far, so no two slots of a film strip or a map look like one record (S-1929). */
function withPlaceholders(value: JsonValue, count = { n: 0 }): JsonValue {
  if (Array.isArray(value)) {
    return (value as readonly JsonValue[]).map((v) => withPlaceholders(v, count));
  }
  if (value === null || typeof value !== "object") return value;
  const object = value as Readonly<Record<string, JsonValue>>;
  const out: Record<string, JsonValue> = {};
  for (const [key, v] of Object.entries(object)) {
    if ((key === "recordId" || key === "mediaId") && v === "") out[key] = placeholderId(count.n++);
    else if (key === "videoId" && v === "") {
      const provider = typeof object.provider === "string" ? object.provider : "";
      out[key] = PLACEHOLDER_VIDEO[provider] ?? "";
    } else out[key] = withPlaceholders(v, count);
  }
  return out;
}

/** IDs for the section and column a widget preset is checked and drawn in. */
const WRAP_SECTION = "packwrapsection";
const WRAP_COLUMN = "packwrapcolumn";

function asLayout(kind: PresetKind, node: JsonValue): JsonValue {
  if (kind === "section") return { sections: [node] };
  return {
    sections: [
      {
        id: WRAP_SECTION,
        kind: "section",
        children: [{ id: WRAP_COLUMN, kind: "column", span: { desktop: 12 }, children: [node] }],
      },
    ],
  };
}

/** The layout check's path for the preset's own node, in the wrapped layout. */
function nodePrefix(kind: PresetKind): readonly (string | number)[] {
  return kind === "section" ? ["sections", 0] : ["sections", 0, "children", 0, "children", 0];
}

/** Moves a path the layout check gave onto the preset's own `node`. */
function onPreset(
  kind: PresetKind,
  index: number,
  path: readonly (string | number)[],
): (string | number)[] {
  const prefix = nodePrefix(kind);
  const inside = prefix.every((p, i) => path[i] === p);
  return ["presets", index, "node", ...(inside ? path.slice(prefix.length) : [])];
}

// ---------------------------------------------------------------- the pack

function plainText(
  value: unknown,
  path: (string | number)[],
  max: number,
  required: boolean,
  issues: IssueList,
): string | undefined {
  if (value === undefined && !required) return undefined;
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > max ||
    !PLAIN_TEXT.test(value) ||
    value.normalize("NFC") !== value
  ) {
    issues.add(
      path,
      "invalid_text",
      `"${String(path[path.length - 1])}" is plain text of at most ${String(max)} characters: letters, digits, spaces and ordinary punctuation, no markup.`,
    );
    return undefined;
  }
  return value;
}

function refused(
  path: readonly (string | number)[],
  code: string,
  message: string,
): Validated<never> {
  return { ok: false, issues: [{ path, code, message }] };
}

function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: (string | number)[],
  issues: IssueList,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.add([...path, key], "unknown_key", `"${key}" isn't part of a pack file.`);
    }
  }
}

/** Reads a pack file's text (JSON) and checks it; never throws. */
export function parsePack(text: unknown): Validated<CheckedPack> {
  if (typeof text !== "string") return refused([], "not_text", "A pack file is JSON text.");
  if (text.length > MAX_PACK_FILE_LENGTH) {
    return refused(
      [],
      "too_large",
      `A pack file is at most ${String(MAX_PACK_FILE_LENGTH)} characters.`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refused([], "not_json", "This pack file isn't valid JSON.");
  }
  return validatePack(value);
}

/**
 * Checks an untrusted pack (already parsed) and returns a frozen copy with
 * its warnings, or every problem found. Never throws.
 */
export function validatePack(input: unknown): Validated<CheckedPack> {
  try {
    return checkPack(input);
  } catch {
    return refused([], "unreadable", "This pack could not be read as plain data.");
  }
}

function checkPack(input: unknown): Validated<CheckedPack> {
  const issues = new IssueList(100);
  const data = readPlainData(input, [], READ_LIMITS, issues);
  if (data === undefined) return { ok: false, issues: issues.items };
  if (!isPlainObject(data)) return refused([], "not_an_object", "A pack is one JSON object.");
  // The format first: a file of another kind or a newer format says only that.
  if (data.format !== PACK_FORMAT) {
    return refused(["format"], "not_a_pack", `A pack file says "format": "${PACK_FORMAT}".`);
  }
  const newer = (v: unknown, max: number) =>
    typeof v === "number" && Number.isSafeInteger(v) && v > max;
  if (
    newer(data.formatVersion, PACK_FORMAT_VERSION) ||
    newer(data.layoutFormat, LAYOUT_FORMAT_VERSION)
  ) {
    return refused(
      [newer(data.formatVersion, PACK_FORMAT_VERSION) ? "formatVersion" : "layoutFormat"],
      "newer_format",
      "This pack is for a newer Oculus. Update Oculus, or ask for a version of the pack for this one.",
    );
  }
  if (data.formatVersion !== PACK_FORMAT_VERSION) {
    return refused(
      ["formatVersion"],
      "invalid_format_version",
      `"formatVersion" must be ${String(PACK_FORMAT_VERSION)}.`,
    );
  }
  unknownKeys(data, TOP_KEYS, [], issues);

  const key = data.key;
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
    issues.add(
      ["key"],
      "invalid_key",
      '"key" is 2 to 40 lowercase letters, digits and dashes, starting with a letter.',
    );
  }
  const name = plainText(data.name, ["name"], 60, true, issues);
  plainText(data.description, ["description"], 500, false, issues);
  if (typeof data.version !== "string" || !VERSION_PATTERN.test(data.version)) {
    issues.add(["version"], "invalid_version", '"version" is three numbers, like "1.0.0".');
  }
  if (!(THEME_LICENSES as readonly unknown[]).includes(data.license)) {
    issues.add(["license"], "invalid_license", `"license" is one of ${THEME_LICENSES.join(", ")}.`);
  }
  if (
    typeof data.layoutFormat !== "number" ||
    !Number.isSafeInteger(data.layoutFormat) ||
    data.layoutFormat < 1
  ) {
    issues.add(
      ["layoutFormat"],
      "invalid_layout_format",
      `"layoutFormat" is the layout document's format the pack was made for, ${String(LAYOUT_FORMAT_VERSION)} for this Oculus.`,
    );
  }

  const list = data.presets;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_PACK_PRESETS) {
    issues.add(
      ["presets"],
      "invalid_presets",
      `"presets" is a list of 1 to ${String(MAX_PACK_PRESETS)} presets.`,
    );
    return { ok: false, issues: issues.items };
  }

  const fallback = starterTheme(DEFAULT_STARTER_THEME_KEY);
  const warnings: AccessibilityFinding[] = [];
  const keys = new Set<string>();
  (list as readonly JsonValue[]).forEach((raw, index) => {
    const at: (string | number)[] = ["presets", index];
    if (!isPlainObject(raw)) {
      issues.add(at, "not_an_object", "A preset is { key, name, description?, kind, node }.");
      return;
    }
    const preset = raw;
    unknownKeys(preset, PRESET_KEYS, at, issues);
    const presetKey = preset.key;
    if (typeof presetKey !== "string" || !KEY_PATTERN.test(presetKey)) {
      issues.add(
        [...at, "key"],
        "invalid_key",
        "A preset's key is 2 to 40 lowercase letters, digits and dashes, starting with a letter.",
      );
    } else if (keys.has(presetKey)) {
      issues.add([...at, "key"], "duplicate_key", `Two presets have the key "${presetKey}".`);
    } else {
      keys.add(presetKey);
    }
    const presetName = plainText(preset.name, [...at, "name"], 60, true, issues);
    plainText(preset.description, [...at, "description"], 500, false, issues);
    const kind = PRESET_KINDS.find((k) => k === preset.kind);
    if (kind === undefined) {
      issues.add([...at, "kind"], "invalid_kind", 'A preset\'s kind is "section" or "widget".');
      return;
    }
    const node = preset.node;
    if (!isPlainObject(node) || node.kind !== kind) {
      issues.add(
        [...at, "node"],
        "invalid_node",
        `A ${kind} preset's node is one ${kind} of the layout document.`,
      );
      return;
    }
    // What no pack may hold, named first and plainly.
    const before = issues.count;
    scanPreset(node, [...at, "node"], issues);
    if (issues.count > before) return;
    // The layout document's own check, as a page's before it is saved.
    const layoutIssues: Issue[] = [];
    const layout = checkLayout(
      asLayout(kind, withPlaceholders(node)),
      [],
      layoutIssues,
      checkBlock,
    );
    for (const i of layoutIssues) issues.add(onPreset(kind, index, i.path), i.code, i.message);
    if (layout === undefined || layoutIssues.length > 0) return;
    // Locked: no Advanced design values, even for sites that have it on.
    for (const path of customValuePaths(layout)) {
      issues.add(
        onPreset(kind, index, path),
        "advanced_value_in_pack",
        "A pack holds the theme's colours, sizes and spacing only: custom (Advanced design) values are refused, because a pack is made for any site.",
      );
    }
    if (fallback === undefined) {
      issues.add(at, "unreadable", "The default theme to check the preset with is missing.");
      return;
    }
    // The accessibility check, drawn with the default theme, locked.
    for (const finding of checkLayoutAccessibility({
      layout,
      colors: fallback.colors,
      baseSize: fallback.text.baseSize,
      advancedDesign: false,
      path: [],
      key: `presets/${typeof presetKey === "string" ? presetKey : String(index)}`,
      where: `Preset "${presetName ?? String(index + 1)}"`,
    })) {
      const path = onPreset(kind, index, finding.path);
      if (finding.severity === "serious") issues.add(path, finding.code, finding.message);
      else warnings.push(Object.freeze({ ...finding, path: Object.freeze(path) }));
    }
  });

  if (issues.count > 0 || name === undefined) return { ok: false, issues: issues.items };
  // The checked copy (readPlainData's), never the caller's object: address slots stay empty.
  return {
    ok: true,
    value: Object.freeze({
      pack: deepFreeze(data) as unknown as Pack,
      warnings: Object.freeze(warnings),
    }),
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
