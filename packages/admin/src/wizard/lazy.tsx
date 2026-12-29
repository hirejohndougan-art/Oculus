/** The wizards on the records list and on an item's own page (S-931c), fetched when shown. */
import { Suspense } from "react";
import type { WizardHome } from "./registry";
import { lazyPart } from "../lazyScreen";

const Area = lazyPart(() => import("./AreaWizards").then((m) => ({ default: m.AreaWizards })));
const Item = lazyPart(() => import("./ItemWizards"));
const Use = lazyPart(() => import("./AreaWizards").then((m) => ({ default: m.UseWizard })));

export function AreaWizardsLazy(props: {
  readonly home: WizardHome;
  readonly siteId: string;
  readonly skip?: readonly string[];
}) {
  return (
    <Suspense fallback={null}>
      <Area {...props} />
    </Suspense>
  );
}

export function ItemWizardsLazy(props: { readonly siteId: string; readonly recordId: string }) {
  return (
    <Suspense fallback={null}>
      <Item {...props} />
    </Suspense>
  );
}

export function UseWizardLazy(props: { readonly job: string; readonly siteId?: string }) {
  return (
    <Suspense fallback={null}>
      <Use {...props} />
    </Suspense>
  );
}
