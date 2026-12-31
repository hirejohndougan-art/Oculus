/**
 * A settings page's own heading (S-3660). The page's name is already its
 * title, so a heading that only says it again is left to screen readers;
 * one that says more ("Bags (BagIt)") is shown.
 */
import { createContext, use } from "react";

/** The page's name as its title shows it; none outside the settings' frame. */
export const SettingsPageName = createContext<string | undefined>(undefined);

export function SettingsTitle(props: {
  readonly children: string;
  readonly className?: string | undefined;
  readonly id?: string;
}) {
  const said = use(SettingsPageName) === props.children;
  return (
    <h2
      {...(props.id === undefined ? {} : { id: props.id })}
      className={said ? "visually-hidden" : props.className}
    >
      {props.children}
    </h2>
  );
}
