/** The booking check and the "due a second look" page (S-634), each fetched when first shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import type { BookedNoteProps } from "./BookedNote";
import { lazyPart } from "../lazyScreen";

const Booked = lazyPart(() => import("./BookedNote").then((m) => ({ default: m.BookedNote })));
const Due = lazyPart(() => import("./CareDue").then((m) => ({ default: m.CareDue })));

export function BookedNoteLazy(props: BookedNoteProps) {
  // Nothing is fetched until there is something to check.
  if (props.recordIds.length === 0) return null;
  return (
    <Suspense fallback={null}>
      <Booked {...props} />
    </Suspense>
  );
}

/** `/storage/care-due`. */
export function CareDueLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Due />
    </Suspense>
  );
}
