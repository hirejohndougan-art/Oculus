import type { ComponentType } from "react";

/** What the typed tests use of the copied controls.jsx. */
export const Field: ComponentType<{
  readonly control: object;
  readonly settings: Record<string, unknown>;
  readonly onChange: (patch: Record<string, unknown>) => void;
  readonly device: string;
  readonly setDevice: () => void;
}>;
export const MediaSource: ComponentType<{
  readonly v: object;
  readonly line: boolean;
  readonly onChange: (v: object) => void;
}>;
