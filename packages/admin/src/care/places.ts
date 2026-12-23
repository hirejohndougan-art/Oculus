/** Every storage place by its whole name, for a pick list (S-555). */
import type { StorageView } from "../storage/queries";

export function placeChoices(
  view: StorageView,
): readonly { readonly id: string; readonly label: string }[] {
  const byId = new Map(view.locations.map(({ location }) => [location.id, location]));
  const label = (id: string, below: number): string => {
    const place = byId.get(id);
    if (place === undefined) return "";
    // No storage has 20 levels: a loop in bad data ends here.
    return place.parentId === undefined || below > 20
      ? place.name
      : `${label(place.parentId, below + 1)} › ${place.name}`;
  };
  return view.locations
    .filter(({ location }) => location.kind !== "external")
    .map(({ location }) => ({ id: location.id, label: label(location.id, 0) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}
