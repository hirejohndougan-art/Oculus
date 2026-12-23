/**
 * Keyboard focus on a loan's page (S-129). Its forms open in place of the
 * button that opens them, and a saved loan is drawn again, so the element
 * with the focus goes away: without this, a keyboard or screen reader
 * starts again from the top of the page.
 */
import { useEffect, useRef, type ReactNode } from "react";

/** Focuses the element it is given when it first shows. */
export function focusFirst(element: HTMLElement | null): void {
  element?.focus();
}

/** The heading of a form just opened: it takes the focus, so its name is read first. */
export function FormTitle(props: { readonly id: string; readonly children: ReactNode }) {
  return (
    <h3 id={props.id} tabIndex={-1} ref={focusFirst}>
      {props.children}
    </h3>
  );
}

/** Gives the focus back to the button `id` once what it opened is closed. */
export function useReturnFocus(open: boolean, id: string): void {
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) document.getElementById(id)?.focus();
    was.current = open;
  }, [open, id]);
}

/** What was just saved, read out and given the focus: its form is gone. */
export function Said(props: { readonly children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (props.children !== "") ref.current?.focus();
  }, [props.children]);
  return (
    <p
      role="status"
      tabIndex={-1}
      ref={ref}
      className={props.children === "" ? "visually-hidden" : undefined}
    >
      {props.children}
    </p>
  );
}
