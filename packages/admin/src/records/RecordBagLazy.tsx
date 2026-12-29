/** "Make a bag" on a record's screen (S-539), fetched when shown. */
import { Suspense, type ComponentProps } from "react";
import { useMe } from "../frame/useMe";
import { lazyPart } from "../lazyScreen";

const Panel = lazyPart(() => import("./RecordBag"));

/** System managers only; the server checks again. */
export function RecordBagLazy(props: ComponentProps<typeof Panel>) {
  const me = useMe();
  if (me.data?.systemAdmin !== true) return null;
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
