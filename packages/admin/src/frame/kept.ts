/**
 * Screens kept behind a site's password page (S-099, Frame.tsx): while a
 * site locked under someone's hands waits for its password, its screens are
 * hidden with what was typed. A question such a screen must still ask in
 * sight (the record editor's "Leave without saving?" when the person goes
 * elsewhere instead of unlocking) is drawn into this place, which the frame
 * puts above the password page; `null` whenever the screens are in sight.
 */
import { createContext } from "react";

export const KeptPromptPlace = createContext<HTMLElement | null>(null);
