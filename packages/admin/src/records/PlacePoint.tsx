/**
 * Picking a place's own point on a map (T-210i), beside its latitude and
 * longitude boxes in the record's form, and how sure the point is. The same
 * map as other records' (S-493b, D-640), but nothing is saved here: a place
 * keeps its point in its record, saved with the rest of the form. The
 * provider is asked for nothing until someone opens the map.
 */
import { Suspense, useState, type ReactNode } from "react";
import type { MapPoint } from "@oculus/core/map-picker";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { typedCoordinate } from "./PositionPanel";
import styles from "./Records.module.css";
import { lazyPart } from "../lazyScreen";

const MapPicker = lazyPart(() => import("./MapPicker").then((m) => ({ default: m.MapPicker })));

export function PlacePoint(props: {
  readonly siteId: string;
  /** Left out while the place isn't saved yet. */
  readonly recordId: string | undefined;
  readonly latitude: string;
  readonly longitude: string;
  readonly onPick: (point: MapPoint) => void;
  /** The template's own question of how sure the point is; undefined when it has none. */
  readonly certainty: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const lat = typedCoordinate(props.latitude, 90);
  const lng = typedCoordinate(props.longitude, 180);
  const point = lat === undefined || lng === undefined ? undefined : { lat, lng };
  return (
    <div className={styles.wide}>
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
            recordId={props.recordId}
            forPlace
            point={point}
            onPick={props.onPick}
          />
        </Suspense>
      ) : null}
      {props.certainty ?? <p className={styles.meta}>{t("position.no_certainty")}</p>}
    </div>
  );
}
