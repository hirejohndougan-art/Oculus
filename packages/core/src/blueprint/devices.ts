/** Blueprint's devices, at Oculus's own widths (D-247, D-634). */
export const DEVICES = Object.freeze(["desktop", "tablet", "mobile"] as const);
export type BlueprintDevice = (typeof DEVICES)[number];

/** Where a rule applies: a device and below, or one of two ranges. */
export type RuleDevice = BlueprintDevice | "desktop_up" | "tablet_only";

/** In the order their rules are written ("" for everywhere). */
export const DEVICE_QUERIES: Readonly<Record<RuleDevice, string>> = Object.freeze({
  desktop: "",
  desktop_up: "@media (min-width:48rem)",
  tablet_only: "@media (min-width:48rem) and (max-width:63.99rem)",
  tablet: "@media (max-width:63.99rem)",
  mobile: "@media (max-width:47.99rem)",
});
