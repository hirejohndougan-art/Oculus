/**
 * Opens Blueprint's editor (T-199b). Its files read `window.BPB_CONFIG` once,
 * as they load, so the settings are put there first and the editor is
 * imported after; a second page is opened by loading the screen again
 * (`needsReload`), never by mounting the editor twice in one document.
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { setBlueprintHost, type BlueprintHost } from "./wp";

/** The page, the widgets' settings and the site's look, in the shape Blueprint's editor reads. */
export type BlueprintConfig = Readonly<Record<string, unknown>>;

declare global {
  interface Window {
    BPB_CONFIG?: BlueprintConfig;
  }
}

/** True once the editor's files have loaded with some page's settings. */
export function needsReload(): boolean {
  return window.BPB_CONFIG !== undefined;
}

/** Shows the editor in `root` (its stylesheet expects the id `bpb-editor`). Returns how to close it. */
export async function openBlueprint(
  root: HTMLElement,
  config: BlueprintConfig,
  host: BlueprintHost,
): Promise<() => void> {
  if (needsReload()) throw new Error("The page builder is already open; load the screen again.");
  window.BPB_CONFIG = config;
  setBlueprintHost(host);
  root.id = "bpb-editor";
  await Promise.all([import("./editor.css"), import("./oculus.css")]);
  const { default: App } = await import("./App");
  const view = createRoot(root);
  view.render(createElement(App));
  return () => {
    view.unmount();
  };
}
