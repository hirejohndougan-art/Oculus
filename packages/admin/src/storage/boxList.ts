/**
 * The box list (T-133f2): every container with its path, type, indicator,
 * barcode and profile, as rows for the bulk screen and as CSV. A cell a
 * spreadsheet would read as a formula is made text (`csvCell`).
 */
import { csvCell } from "../accessions/printoutData";
import { sizeText, type StorageLocation, type StorageView } from "./queries";
import { t } from "../i18n";

export interface BoxRow {
  readonly location: StorageLocation;
  readonly version: number;
  readonly path: string;
  readonly profile: string;
}

export function pathOf(view: StorageView, id: string | undefined): string {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const names: string[] = [];
  let at = id === undefined ? undefined : byId.get(id);
  for (let i = 0; at !== undefined && i < 16; i += 1) {
    names.unshift(at.name);
    at = at.parentId === undefined ? undefined : byId.get(at.parentId);
  }
  return names.join(" › ");
}

export function boxRows(view: StorageView): readonly BoxRow[] {
  const profiles = new Map(view.profiles.map((p) => [p.profile.id, p.profile]));
  return view.locations
    .filter((l) => l.location.container === true)
    .map((l) => {
      const profile =
        l.location.profileId === undefined ? undefined : profiles.get(l.location.profileId);
      return {
        location: l.location,
        version: l.version,
        path: pathOf(view, l.location.id),
        profile: profile === undefined ? "" : `${profile.name} (${sizeText(profile)})`,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
}

const COLUMNS = () => [
  t("admin.storage.box_list.container"),
  t("admin.storage.box_list.where"),
  t("admin.storage.box_list.type"),
  t("admin.storage.box_list.indicator"),
  t("admin.storage.box_list.barcode"),
  t("admin.storage.box_list.profile"),
];

export function boxCsv(rows: readonly BoxRow[]): string {
  const lines = [
    COLUMNS(),
    ...rows.map((r) => [
      r.location.name,
      placeOf(r.path),
      r.location.containerType ?? "",
      r.location.indicator ?? "",
      r.location.barcode ?? "",
      r.profile,
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The place it sits in: its path without its own name. */
function placeOf(path: string): string {
  const parts = path.split(" › ");
  return parts.slice(0, -1).join(" › ");
}
