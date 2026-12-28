/** A link to another screen that looks like a button (S-2800). */
import type { ReactNode } from "react";
import { Link } from "react-router";
import ui from "../components/ui.module.css";

export function WayLink(props: {
  readonly to: string;
  readonly children: ReactNode;
  /** A fuller name than the words shown, which it must start with or hold. */
  readonly label?: string;
  readonly variant?: "primary" | "secondary";
}) {
  return (
    <Link
      className={`${ui.button} ${ui[props.variant ?? "secondary"]}`}
      to={props.to}
      {...(props.label === undefined ? {} : { "aria-label": props.label })}
    >
      {props.children}
    </Link>
  );
}
