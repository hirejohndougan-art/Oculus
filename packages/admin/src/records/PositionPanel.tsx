/**
 * "Position on a map" (S-493 part a, D-637, D-484) on a record's screen,
 * for any record but a place (a place has its own coordinates field): a
 * latitude and longitude typed in, and how exactly a public map may show
 * it: exactly, blurred to about a kilometre (a grave, a find site, a
 * private house), or not at all. Or picked on a map (S-493b, D-640), which
 * fills in the same two fields; the map's provider is asked for nothing
 * until someone opens it. The server says who may change the position;
 * someone who can't see the record doesn't see the panel.
 */
import { Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "./controls";
import styles from "./Records.module.css";
import { lazyPart } from "../lazyScreen";

const MapPicker = lazyPart(() => import("./MapPicker").then((m) => ({ default: m.MapPicker })));

const PRECISIONS = ["exact", "blurred", "hidden"] as const;

interface PositionView {
  readonly recordId: string;
  readonly position: {
    readonly latitude: number;
    readonly longitude: number;
    readonly precision: (typeof PRECISIONS)[number];
  } | null;
  readonly canChange: boolean;
}

export const recordPositionKey = (recordId: string) => ["record", recordId, "position"] as const;

/** A typed coordinate as a number, or undefined when it isn't one in range. */
export function typedCoordinate(text: string, limit: number): number | undefined {
  const trimmed = text.trim();
  if (!/^-?\d{1,3}(\.\d{1,8})?$/u.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Math.abs(value) <= limit ? value : undefined;
}

export function PositionPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const path = `/api/records/${encodeURIComponent(props.recordId)}/position`;
  const read = useQuery({
    queryKey: recordPositionKey(props.recordId),
    queryFn: () => api<PositionView>(path, { site: props.siteId }),
    retry: false,
  });
  // Kept here: the form below starts again once a change is saved.
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  // Once read, the form stays though reading again fails: a save without
  // signal would otherwise take what was typed, and why it failed, with it (S-1731).
  if (read.data === undefined) return null;
  const view = read.data;
  if (!view.canChange && view.position === null) return null;
  // Keyed by the stored position, so the form starts again from what was saved.
  const key =
    view.position === null
      ? "none"
      : `${String(view.position.latitude)},${String(view.position.longitude)},${view.position.precision}`;
  return (
    <PositionForm
      key={key}
      {...props}
      path={path}
      view={view}
      status={status}
      setStatus={setStatus}
    />
  );
}

function PositionForm(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly path: string;
  readonly view: PositionView;
  readonly status: { tone: "green" | "amber"; text: string } | undefined;
  readonly setStatus: (status: { tone: "green" | "amber"; text: string }) => void;
}) {
  const { view, path, status, setStatus } = props;
  const queries = useQueryClient();
  const [latitude, setLatitude] = useState(
    view.position === null ? "" : String(view.position.latitude),
  );
  const [longitude, setLongitude] = useState(
    view.position === null ? "" : String(view.position.longitude),
  );
  const [precision, setPrecision] = useState<string>(view.position?.precision ?? "exact");
  const [busy, setBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  // The fields wait until they are asked for (T-204c): most records need none.
  const [changing, setChanging] = useState(view.position !== null);

  const lat = typedCoordinate(latitude, 90);
  const lng = typedCoordinate(longitude, 180);
  async function send(body: unknown, done: string) {
    setBusy(true);
    try {
      await api(path, { method: "PUT", body, site: props.siteId });
      setStatus({ tone: "green", text: done });
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    } finally {
      await queries.invalidateQueries({ queryKey: recordPositionKey(props.recordId) });
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="record-position-title">
      <h2 id="record-position-title" className={styles.sectionTitle}>
        {t("position.title")}
      </h2>
      {changing ? <p className={styles.meta}>{t("position.help")}</p> : null}
      {view.position === null ? (
        <p className={styles.meta}>{t("position.none")}</p>
      ) : (
        <p className={styles.meta}>
          {t("position.now", {
            latitude: String(view.position.latitude),
            longitude: String(view.position.longitude),
            precision: t(`position.precision.${view.position.precision}`),
          })}
        </p>
      )}
      {view.canChange ? (
        <>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              expanded={mapOpen}
              onPress={() => {
                setMapOpen(!mapOpen);
                setChanging(true);
              }}
            >
              {mapOpen ? t("position.pick_close") : t("position.pick")}
            </Button>
            {changing ? null : (
              <Button
                variant="secondary"
                onPress={() => {
                  setChanging(true);
                }}
              >
                {t("position.type")}
              </Button>
            )}
          </div>
          {mapOpen ? (
            <Suspense fallback={<p role="status">{t("position.map.loading")}</p>}>
              <MapPicker
                siteId={props.siteId}
                recordId={props.recordId}
                point={lat === undefined || lng === undefined ? undefined : { lat, lng }}
                onPick={(point) => {
                  setLatitude(String(point.lat));
                  setLongitude(String(point.lng));
                }}
              />
            </Suspense>
          ) : null}
          {changing ? (
            <>
              {" "}
              <TextInput
                label={t("position.latitude")}
                value={latitude}
                onChange={setLatitude}
                maxLength={14}
                {...(latitude !== "" && lat === undefined
                  ? { errors: [t("position.latitude_bad")] }
                  : {})}
              />
              <TextInput
                label={t("position.longitude")}
                value={longitude}
                onChange={setLongitude}
                maxLength={14}
                {...(longitude !== "" && lng === undefined
                  ? { errors: [t("position.longitude_bad")] }
                  : {})}
              />
              <Choice
                label={t("position.precision_label")}
                value={precision}
                onChange={setPrecision}
                options={PRECISIONS.map((id) => ({ id, label: t(`position.precision.${id}`) }))}
              />
              <div className={styles.actions}>
                <Button
                  isDisabled={busy || lat === undefined || lng === undefined}
                  onPress={() =>
                    void send(
                      { position: { latitude: lat, longitude: lng, precision } },
                      t("position.saved"),
                    )
                  }
                >
                  {t("position.save")}
                </Button>
                {view.position === null ? null : (
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => void send({ position: null }, t("position.cleared"))}
                  >
                    {t("position.clear")}
                  </Button>
                )}
              </div>
            </>
          ) : null}
        </>
      ) : null}
      <div aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
    </section>
  );
}
