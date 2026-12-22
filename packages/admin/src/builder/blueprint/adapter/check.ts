/**
 * Oculus's accessibility check as the editor's Accessibility panel shows it
 * (T-199f): the rules the server publishes by, run on what is on the canvas
 * now, each finding at its element. With the ADA lock on, a colour or font
 * from outside the theme is one too.
 */
import {
  PART_GROUNDS,
  checkElementsAccessibility,
  customElementPaths,
  type PageElement,
} from "@oculus/core/blueprint";
import { t } from "../../../i18n";
import { pageElementsOf, type Values } from "./values";

export interface PanelIssue {
  readonly id: string | null;
  readonly level: "error" | "warning";
  readonly code: string;
  readonly msg: string;
  readonly text: string;
}

export interface CheckLook {
  readonly colors: Readonly<Record<string, string>>;
  readonly baseSize: number;
  readonly advanced: boolean;
}

/** The element a path from the page's elements goes through last. */
function elementOn(
  elements: readonly PageElement[],
  path: readonly (string | number)[],
): string | null {
  let list = elements;
  let id: string | null = null;
  for (const step of path) {
    if (step === "settings") break;
    if (typeof step !== "number") continue;
    const element = list[step];
    if (element === undefined) break;
    id = element.id;
    list = element.elType === "widget" ? [] : element.elements;
  }
  return id;
}

export function panelCheck(
  look: CheckLook,
  values: Values,
): (elements: readonly unknown[], part: string) => readonly PanelIssue[] {
  return (typed, part) => {
    const elements = pageElementsOf(typed, { ...values, lenient: true });
    const found = checkElementsAccessibility({
      elements,
      colors: look.colors,
      baseSize: look.baseSize,
      ...(part === "header" || part === "footer" ? { ground: PART_GROUNDS[part] } : {}),
    }).map((f): PanelIssue => ({
      id: f.elementId,
      level: f.severity === "serious" && !look.advanced ? "error" : "warning",
      code: f.code,
      msg: f.message,
      text: "",
    }));
    const outside = look.advanced
      ? []
      : [...new Set(customElementPaths(elements).map((path) => elementOn(elements, path)))].map(
          (id): PanelIssue => ({
            id,
            level: "error",
            code: "outside-theme",
            msg: t("builder.bp.outside_theme"),
            text: "",
          }),
        );
    return [...outside, ...found];
  };
}
