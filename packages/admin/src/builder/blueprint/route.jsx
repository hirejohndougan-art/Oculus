/**
 * A tour's route line (T-214, D-1202): drawn on the tour's own map, as the
 * public page draws it, so what is drawn is what visitors see. A click or a
 * tap adds a point, and so does Enter where the arrow keys put the cross.
 * Kept as text ("lat,lng;lat,lng"). Ours; controls.jsx shows it.
 */
import { routePoints, routeText, MAX_ROUTE_POINTS } from "@oculus/core/map-picker";
import { wp } from "./wp";
import { config } from "./store";

const { useState, useEffect, useRef } = wp.element;
const { __, sprintf } = wp.i18n;

/** A point of the map's picture, in its own units, as a place in the world. */
export function pointAt(map, left, top) {
  const scale = 256 * 2 ** map.zoom;
  const x = (map.left + left) / scale;
  const y = (map.top + top) / scale;
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
    lng: x * 360 - 180,
  };
}
/** Where a place in the world is on the map's picture. */
export function spotOf(map, point) {
  const scale = 256 * 2 ** map.zoom;
  const lat = (point.lat * Math.PI) / 180;
  return {
    left: ((point.lng + 180) / 360) * scale - map.left,
    top: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale - map.top,
  };
}

/** The drawn map and the stops on it, from the page's own markup. */
export function mapFrom(html) {
  const page = new DOMParser().parseFromString(html, "text/html");
  const svg = page.querySelector(".page-tour svg.map");
  if (!svg) {
    return undefined;
  }
  const number = (name) => Number(svg.getAttribute(name));
  const [, , width, height] = (svg.getAttribute("viewBox") || "").split(" ").map(Number);
  svg.querySelectorAll("polyline").forEach((line) => line.remove());
  const stops = Array.from(page.querySelectorAll(".page-tour .tour-stops > li[data-lat]")).map(
    (li) => ({
      lat: Number(li.getAttribute("data-lat")),
      lng: Number(li.getAttribute("data-lng")),
    }),
  );
  const pictures = Array.from(svg.querySelectorAll("image")).map((image) => ({
    href: image.getAttribute("href"),
    x: Number(image.getAttribute("x")),
    y: Number(image.getAttribute("y")),
    size: Number(image.getAttribute("width")),
  }));
  const credit = page.querySelector(".page-tour .map-credit");
  return {
    zoom: number("data-map-zoom"),
    left: number("data-map-left"),
    top: number("data-map-top"),
    width,
    height,
    stops,
    pictures,
    credit: credit ? credit.textContent.replace(/\s+/g, " ").trim() : "",
  };
}

export function RouteControl({ value, onChange, settings, el }) {
  const points = routePoints(value || "") || [];
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className="bpb-btn bpb-btn--secondary" onClick={() => setOpen(true)}>
        {points.length ? __("Change the route", "blueprint-builder") : __("Draw the route", "blueprint-builder")}
      </button>
      <p className="bpb-field__help">
        {points.length
          ? sprintf(__("%d points drawn.", "blueprint-builder"), points.length)
          : __("No line yet. The stops still show, each with directions.", "blueprint-builder")}
      </p>
      {open && (
        <RouteDialog
          el={el}
          settings={settings}
          points={points}
          onClose={() => setOpen(false)}
          onDone={(next) => {
            setOpen(false);
            onChange(next.length < 2 ? undefined : routeText(next));
          }}
        />
      )}
    </div>
  );
}

function RouteDialog({ el, settings, points: first, onClose, onDone }) {
  const dialog = useRef(null);
  const [map, setMap] = useState(null);
  const [points, setPoints] = useState(first);
  const [cross, setCross] = useState(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) {
      box.showModal();
    }
    let here = true;
    wp.apiFetch({
      path: "/bpb/v1/render-elements",
      method: "POST",
      data: { post_id: config.post.id, items: [{ element: { ...el, settings } }] },
    })
      .then((res) => {
        const [item] = (res && res.items) || [];
        if (here) {
          setMap(mapFrom((item && item.html) || "") || false);
        }
      })
      .catch(() => here && setMap(false));
    return () => {
      here = false;
    };
  }, []);

  const add = (point) => {
    if (points.length >= MAX_ROUTE_POINTS) {
      setSaid(sprintf(__("A route has at most %d points.", "blueprint-builder"), MAX_ROUTE_POINTS));
      return;
    }
    setPoints([...points, point]);
    setSaid(sprintf(__("Point %d added.", "blueprint-builder"), points.length + 1));
  };
  const undo = () => {
    if (points.length) {
      setPoints(points.slice(0, -1));
      setSaid(sprintf(__("%d points left.", "blueprint-builder"), points.length - 1));
    }
  };
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 4 : 20;
    const by = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    const at = cross || { left: map.width / 2, top: map.height / 2 };
    if (by) {
      setCross({
        left: Math.max(0, Math.min(map.width, at.left + by[0])),
        top: Math.max(0, Math.min(map.height, at.top + by[1])),
      });
    } else if ("Enter" === e.key || " " === e.key) {
      setCross(at);
      add(pointAt(map, at.left, at.top));
    } else if ("Backspace" === e.key || "Delete" === e.key) {
      undo();
    } else {
      return;
    }
    e.preventDefault();
  };
  const onClick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    add(
      pointAt(
        map,
        ((e.clientX - box.left) / box.width) * map.width,
        ((e.clientY - box.top) / box.height) * map.height,
      ),
    );
  };
  const spots = map ? points.map((p) => spotOf(map, p)) : [];
  const line = spots.map((s) => Math.round(s.left) + "," + Math.round(s.top)).join(" ");
  return (
    <dialog
      ref={dialog}
      className="bpb-route"
      aria-labelledby="bpb-route-title"
      // The editor's own shortcuts (Delete takes the whole element) wait outside.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id="bpb-route-title">{__("Draw the route", "blueprint-builder")}</h2>
      {null === map && <p role="status">{__("Getting the map…", "blueprint-builder")}</p>}
      {false === map && (
        <p>
          {__(
            "There is no map to draw on yet. Choose stops whose records are public and have a position.",
            "blueprint-builder",
          )}
        </p>
      )}
      {map && (
        <>
          <p id="bpb-route-help">
            {__(
              "Click along the streets, in the order people go. Or press the arrow keys to move the cross and Enter to add a point.",
              "blueprint-builder",
            )}
          </p>
          <svg
            className="bpb-route__map"
            viewBox={"0 0 " + map.width + " " + map.height}
            role="application"
            tabIndex={0}
            aria-label={__("Map to draw the route on", "blueprint-builder")}
            aria-describedby="bpb-route-help"
            onClick={onClick}
            onKeyDown={onKeyDown}
          >
            {map.pictures.map((p) => (
              <image key={p.href + p.x} href={p.href} x={p.x} y={p.y} width={p.size} height={p.size} />
            ))}
            {map.stops.map((stop, n) => {
              const at = spotOf(map, stop);
              return (
                <g key={n}>
                  <circle className="bpb-route__stop" cx={at.left} cy={at.top} r="12" />
                  <text x={at.left} y={at.top + 4} textAnchor="middle">
                    {n + 1}
                  </text>
                </g>
              );
            })}
            <polyline className="bpb-route__edge" points={line} />
            <polyline className="bpb-route__line" points={line} />
            {spots.map((s, n) => (
              <circle key={n} className="bpb-route__point" cx={s.left} cy={s.top} r="4" />
            ))}
            {cross && (
              <path
                className="bpb-route__cross"
                d={"M" + (cross.left - 12) + " " + cross.top + "h24M" + cross.left + " " + (cross.top - 12) + "v24"}
              />
            )}
          </svg>
          <p className="bpb-field__help">{map.credit}</p>
        </>
      )}
      <p aria-live="polite">{said}</p>
      <div className="bpb-route__buttons">
        {map && (
          <>
            <button type="button" className="bpb-btn bpb-btn--secondary" disabled={!points.length} onClick={undo}>
              {__("Take back the last point", "blueprint-builder")}
            </button>
            <button
              type="button"
              className="bpb-btn bpb-btn--secondary"
              disabled={!points.length}
              onClick={() => {
                setPoints([]);
                setSaid(__("The line is cleared.", "blueprint-builder"));
              }}
            >
              {__("Clear the line", "blueprint-builder")}
            </button>
          </>
        )}
        <button type="button" className="bpb-btn bpb-btn--secondary" onClick={onClose}>
          {__("Cancel", "blueprint-builder")}
        </button>
        {map && (
          <button
            type="button"
            className="bpb-btn bpb-btn--primary"
            disabled={1 === points.length}
            onClick={() => onDone(points)}
          >
            {__("Use this route", "blueprint-builder")}
          </button>
        )}
      </div>
    </dialog>
  );
}
