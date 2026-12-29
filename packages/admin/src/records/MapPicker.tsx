/**
 * The map a record's position is picked on (S-493b, D-640): the System
 * settings' tile provider's pictures (D-179), moved by dragging or the arrow
 * keys, zoomed by its buttons, a double click or + and −; a click, a tap or
 * Enter picks a point and hands it to the form, which saves it. The
 * arithmetic is core's (`@oculus/core/map-picker`).
 *
 * It opens on the record's own point, else the place it links to, else
 * where this person last looked in this session, else the whole world.
 * A place's form uses it too (T-210i): its point is saved with the record.
 * Only the pictures shown are fetched. The page's policy names the
 * provider's one host (admin-files.ts), and each picture's request carries
 * the admin's origin as its Referer and nothing more, which OpenStreetMap's
 * tile policy asks for.
 */
import {
  PLACE_ZOOM,
  POINT_ZOOM,
  WORLD_VIEW,
  clampView,
  isOnView,
  movedView,
  placeOnView,
  pointOnView,
  tileUrl,
  viewTiles,
  zoomedView,
  type MapPoint,
  type MapSize,
  type MapTiles,
  type MapView,
} from "@oculus/core/map-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import own from "./MapPicker.module.css";
import styles from "./Records.module.css";

interface PositionMap {
  readonly tiles: MapTiles | null;
  /** Never for a place, which is where it is itself. */
  readonly linkedPlace?: { readonly latitude: number; readonly longitude: number } | null;
}

/** Where this person last looked: kept for the session (its end clears every query), never stored. */
const LAST_VIEW = ["position-map-view"] as const;
/** The map's height, and its width until it is measured (MapPicker.module.css). */
const HEIGHT = 360;
const FIRST_WIDTH = 640;
/** How far an arrow key moves the map, and how far a press may stray and still be a click. */
const STEP = 80;
const STRAY = 5;

interface Props {
  readonly siteId: string;
  /** The record whose own position it is; none for the point of a place, saved or new (T-210i). */
  readonly recordId?: string;
  /** The point in the form's fields, when they hold one. */
  readonly point: MapPoint | undefined;
  readonly onPick: (point: MapPoint) => void;
}

export function MapPicker(props: Props) {
  const { recordId } = props;
  const read = useQuery({
    queryKey: ["record-position-map", recordId ?? "place"],
    queryFn: () =>
      api<PositionMap>(
        recordId === undefined
          ? "/api/place-map"
          : `/api/records/${encodeURIComponent(recordId)}/position/map`,
        { site: props.siteId },
      ),
    retry: false,
    // Always as the settings are now; the map stays as it opened.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (read.isPending) return <p role="status">{t("position.map.loading")}</p>;
  if (read.isError) return <Note tone="amber">{problemText(read.error)}</Note>;
  const { tiles, linkedPlace = null } = read.data;
  if (tiles === null) return <Note tone="blue">{t("position.map.none")}</Note>;
  return <PickerMap {...props} tiles={tiles} linkedPlace={linkedPlace} />;
}

function PickerMap(
  props: Props & {
    readonly tiles: MapTiles;
    readonly linkedPlace: NonNullable<PositionMap["linkedPlace"]> | null;
  },
) {
  const { tiles, point, onPick } = props;
  const queries = useQueryClient();
  const helpId = useId();
  const map = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<MapSize>({ width: FIRST_WIDTH, height: HEIGHT });
  const [view, setView] = useState<MapView>(() =>
    clampView(
      point !== undefined
        ? { ...point, zoom: POINT_ZOOM }
        : props.linkedPlace !== null
          ? {
              lat: props.linkedPlace.latitude,
              lng: props.linkedPlace.longitude,
              zoom: PLACE_ZOOM,
            }
          : (queries.getQueryData<MapView>(LAST_VIEW) ?? WORLD_VIEW),
      tiles.maxZoom,
    ),
  );
  const [picked, setPicked] = useState<MapPoint>();
  const [pictures, setPictures] = useState<"waiting" | "shown" | "failed">("waiting");
  const drag = useRef<{ x: number; y: number; from: MapView; moved: boolean }>(undefined);

  useEffect(() => {
    const element = map.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const width = Math.round(element.clientWidth);
      if (width > 0) setSize((s) => (s.width === width ? s : { ...s, width }));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  // A position typed while the map is open: the map goes there if it isn't in sight.
  const [followed, setFollowed] = useState(point);
  if (point?.lat !== followed?.lat || point?.lng !== followed?.lng) {
    setFollowed(point);
    if (point !== undefined && !isOnView(view, size, point)) setView({ ...view, ...point });
  }

  function look(next: MapView) {
    setView(next);
    queries.setQueryDefaults(LAST_VIEW, { gcTime: Infinity });
    queries.setQueryData(LAST_VIEW, next);
  }
  function pickAt(left: number, top: number) {
    const found = pointOnView(view, size, left, top);
    setPicked(found);
    onPick(found);
    queries.setQueryDefaults(LAST_VIEW, { gcTime: Infinity });
    queries.setQueryData(LAST_VIEW, { ...found, zoom: view.zoom });
  }
  const pickMiddle = () => {
    pickAt(size.width / 2, size.height / 2);
  };
  const zoomBy = (by: number, at?: { left: number; top: number }) => {
    look(zoomedView(view, size, by, tiles.maxZoom, at));
  };
  /** Where on the map the pointer is. */
  function spot(event: MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { left: event.clientX - box.left, top: event.clientY - box.top };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, from: view, moved: false };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current;
    if (held === undefined || !event.isPrimary || event.buttons === 0) return;
    const dx = event.clientX - held.x;
    const dy = event.clientY - held.y;
    if (!held.moved && Math.hypot(dx, dy) < STRAY) return;
    if (!held.moved) {
      held.moved = true;
      // Kept to the map while dragging, so leaving it doesn't drop it.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    look(movedView(held.from, size, -dx, -dy));
  }
  function onClick(event: MouseEvent<HTMLDivElement>) {
    // The click a drag ends with picks nothing, nor does a double click's second.
    const dragged = drag.current?.moved === true;
    drag.current = undefined;
    if (dragged || event.detail > 1) return;
    const at = spot(event);
    pickAt(at.left, at.top);
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const moves: Record<string, readonly [number, number]> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const move = moves[event.key];
    if (move !== undefined) look(movedView(view, size, move[0], move[1]));
    else if (event.key === "+" || event.key === "=") zoomBy(1);
    else if (event.key === "-" || event.key === "_") zoomBy(-1);
    else if (event.key === "Enter" || event.key === " ") pickMiddle();
    else return;
    event.preventDefault();
  }

  const marker = point === undefined ? undefined : placeOnView(view, size, point);
  return (
    <div className={own.picker}>
      <p id={helpId} className={styles.meta}>
        {t("position.map.help")}
      </p>
      <div
        ref={map}
        className={own.map}
        role="application"
        aria-label={t("position.map.label")}
        aria-describedby={helpId}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerCancel={() => {
          drag.current = undefined;
        }}
        onClick={onClick}
        onDoubleClick={(event) => {
          zoomBy(1, spot(event));
        }}
        onKeyDown={onKeyDown}
      >
        {viewTiles(view, size).map((tile) => (
          <img
            key={`${String(tile.z)}/${String(tile.column)}/${String(tile.y)}`}
            className={own.tile}
            src={tileUrl(tiles, tile.z, tile.x, tile.y)}
            alt=""
            draggable={false}
            referrerPolicy="strict-origin"
            style={{ transform: `translate(${String(tile.left)}px, ${String(tile.top)}px)` }}
            onLoad={() => {
              setPictures("shown");
            }}
            onError={() => {
              setPictures((p) => (p === "shown" ? p : "failed"));
            }}
          />
        ))}
        <span className={own.middle} aria-hidden="true" />
        {marker === undefined ? null : (
          <span
            className={own.marker}
            data-testid="position-marker"
            aria-hidden="true"
            style={{
              transform: `translate(${String(Math.round(marker.left))}px, ${String(Math.round(marker.top))}px)`,
            }}
          />
        )}
      </div>
      <p className={own.credit}>
        {tiles.attributionUrl === undefined ? (
          tiles.attribution
        ) : (
          <a href={tiles.attributionUrl} target="_blank" rel="noopener noreferrer">
            {tiles.attribution}
          </a>
        )}
      </p>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={view.zoom >= tiles.maxZoom}
          onPress={() => {
            zoomBy(1);
          }}
        >
          {t("position.map.zoom_in")}
        </Button>
        <Button
          variant="secondary"
          isDisabled={view.zoom <= 0}
          onPress={() => {
            zoomBy(-1);
          }}
        >
          {t("position.map.zoom_out")}
        </Button>
        <Button variant="secondary" onPress={pickMiddle}>
          {t("position.map.pick_middle")}
        </Button>
      </div>
      {pictures === "failed" ? <Note tone="amber">{t("position.map.no_pictures")}</Note> : null}
      <p className={styles.meta} aria-live="polite">
        {picked === undefined || picked.lat !== point?.lat || picked.lng !== point.lng
          ? ""
          : t(props.recordId === undefined ? "position.place.picked" : "position.map.picked", {
              latitude: String(picked.lat),
              longitude: String(picked.lng),
            })}
      </p>
    </div>
  );
}
