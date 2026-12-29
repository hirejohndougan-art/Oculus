/** Signatures, terms and returns due (S-631), each fetched when shown. */
import { Suspense } from "react";
import { lazyPart } from "../lazyScreen";

const Signatures = lazyPart(() => import("./SignaturePanel"));
const Due = lazyPart(() => import("./ReturnsDue"));
const Terms = lazyPart(() => import("./EntryTerms"));

export function SignaturePanelLazy(props: {
  readonly kind: "intake" | "exit";
  readonly id: string;
  readonly suggested?: string;
  readonly receipt?: boolean;
  readonly unsaved?: boolean;
}) {
  return (
    <Suspense fallback={null}>
      <Signatures {...props} />
    </Suspense>
  );
}

export function ReturnsDueLazy(props: {
  readonly kind?: "intake" | "exit";
  readonly siteId?: string;
}) {
  return (
    <Suspense fallback={null}>
      <Due {...props} />
    </Suspense>
  );
}

export function EntryTermsLazy() {
  return (
    <Suspense fallback={null}>
      <Terms />
    </Suspense>
  );
}
