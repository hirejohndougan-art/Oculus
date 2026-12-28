/**
 * Whether a form's "saved" is still true (S-1459b): what was typed while the
 * save was on its way isn't saved, so the form doesn't say it is, and keeps it
 * for the next save.
 */
import { useCallback, useRef, useState } from "react";

export interface Saved {
  /** Everything in the form is saved, and may be said to be. */
  readonly saved: boolean;
  /** At each change of the form. */
  readonly changed: () => void;
  /** As the form is sent. */
  readonly sent: () => void;
  /** Once it is saved; false when something was changed since it was sent. */
  readonly done: () => boolean;
}

export function useSaved(): Saved {
  const [saved, setSaved] = useState(false);
  const changedSince = useRef(false);
  const changed = useCallback(() => {
    changedSince.current = true;
    setSaved(false);
  }, []);
  const sent = useCallback(() => {
    changedSince.current = false;
    setSaved(false);
  }, []);
  const done = useCallback(() => {
    setSaved(!changedSince.current);
    return !changedSince.current;
  }, []);
  return { saved, changed, sent, done };
}
