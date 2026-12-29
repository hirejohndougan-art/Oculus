/**
 * A place's point picked on a map (T-210i): the map other records have,
 * under the place's latitude and longitude, which a click, a tap or Enter
 * fills in and which can still be typed. Beside it, how sure the point is
 * (T-210b's `location_certainty`, the template's own field), or, for a
 * template without that field, that the point shows as approximate. Nothing
 * is saved here: both are the record's, saved with it. The map's provider is
 * asked for nothing until someone opens the map.
 */
import { Suspense, lazy, useState, type ReactNode } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { coordinate } from "./coordinate";
import type { FieldDefinition, FieldTemplate } from "./model";
import own from "./MapPicker.module.css";
import styles from "./Records.module.css";

const MapPicker = lazy(() => import("./MapPicker").then((m) => ({ default: m.MapPicker })));

/** Core's PLACE_CERTAINTY_KEY, written again so the admin doesn't load the whole of core. */
const PLACE_CERTAINTY_KEY = "location_certainty";

/**
 * The template's field for how sure a place's point is, to be chosen beside
 * the point; none when it isn't a plain list, fills itself or is hidden now.
 */
export function certaintyField(
  template: FieldTemplate | undefined,
  hidden: ReadonlySet<string>,
): FieldDefinition | undefined {
  return template?.fields.find(
    (f) =>
      f.key === PLACE_CERTAINTY_KEY &&
      f.kind === "list" &&
      !f.repeatable &&
      f.calculate === undefined &&
      !hidden.has(f.key),
  );
}

/**
 * A template may repeat a place's point as plain numbers of its own, keyed
 * `latitude` and `longitude`: a picked point fills those too, so the two never
 * disagree. Their keys, where the template has them.
 */
export function pointFields(template: FieldTemplate | undefined): readonly PointField[] {
  return POINT_FIELDS.filter((key) =>
    template?.fields.some(
      (f) => f.key === key && f.kind === "number" && !f.repeatable && f.calculate === undefined,
    ),
  );
}
const POINT_FIELDS = ["latitude", "longitude"] as const;
type PointField = (typeof POINT_FIELDS)[number];

export function PlacePoint(props: {
  readonly siteId: string;
  readonly latitude: string;
  readonly longitude: string;
  readonly onPick: (point: { readonly lat: number; readonly lng: number }) => void;
  readonly template: FieldTemplate | undefined;
  /** The input of `certaintyField`, when there is one. */
  readonly certainty: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const lat = coordinate(props.latitude, 90);
  const lng = coordinate(props.longitude, 180);
  return (
    <div className={own.placePoint}>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          expanded={open}
          onPress={() => {
            setOpen(!open);
          }}
        >
          {open ? t("position.pick_close") : t("position.pick")}
        </Button>
      </div>
      {open ? (
        <Suspense fallback={<p role="status">{t("position.map.loading")}</p>}>
          <MapPicker
            siteId={props.siteId}
            point={lat === undefined || lng === undefined ? undefined : { lat, lng }}
            onPick={props.onPick}
          />
        </Suspense>
      ) : null}
      {props.certainty}
      {props.template?.fields.some((f) => f.key === PLACE_CERTAINTY_KEY) === true ? null : (
        <p className={styles.meta}>{t("position.place.approximate")}</p>
      )}
    </div>
  );
}
