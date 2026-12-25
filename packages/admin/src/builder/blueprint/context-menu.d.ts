export interface MenuItem {
  readonly label: string;
  readonly run?: () => void;
  readonly sub?: readonly MenuItem[];
}
/** The items for an element's right-click menu; `d` as context-menu.jsx says. */
export function elementMenuItems(d: object): readonly MenuItem[];
