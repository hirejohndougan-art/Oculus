/**
 * An old map laid over today's (T-215, D-1465), `/site/old-map.js`: the one
 * public page with a moving map. The page already holds, drawn by the server,
 * today's map with the old one's outline, the scan's own page and the list of
 * what is on it; this puts the moving map in the outline's place once
 * everything it needs is there, and leaves that page as it is when anything is
 * missing (no WebGL 2, a picture that can't be read).
 *
 * Leaflet shows the tiles of the install's map provider (D-179) and Allmaps
 * bends the scan over them in the visitor's browser. It reads only the
 * section's data attributes, and asks only this site for the picture and only
 * the provider for its tiles: no other service, account or key.
 *
 * Bundled by scripts/bundle-old-map.mjs with what it uses.
 */
import * as L from "leaflet";
import { WarpedMapLayer } from "@allmaps/leaflet";
import { openPicture } from "./old-map-picture.js";

/** The size of picture asked for: enough for the screen, never more than one request should carry. */
function sizeFor(sizes, side) {
  const large = (size) => Math.max(size[0], size[1]);
  return sizes.find((size) => large(size) >= side) ?? sizes[sizes.length - 1];
}

function start(section) {
  const facts = JSON.parse(section.getAttribute("data-old-map"));
  const service = section.getAttribute("data-zoom") ?? undefined;
  const file = section.getAttribute("data-original") ?? undefined;
  const still = section.querySelector("[data-still]");
  const place = section.querySelector("[data-moving]");
  const tools = section.querySelector("[data-tools]");
  const said = section.querySelector("[role=status]");
  const fade = tools.querySelector("input[type=range]");
  const shown = tools.querySelector("output");
  const say = (key) => {
    said.textContent = facts.words[key] ?? "";
  };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let map;

  const giveUp = (error) => {
    console.error("The old map couldn't be laid over today's.", error);
    map?.remove();
    place.hidden = true;
    tools.hidden = true;
    still.hidden = false;
    section.setAttribute("data-failed", "");
    say("failed");
  };

  const lay = async () => {
    say("loading");
    // Asked before anything is loaded: without it the page stays as it was drawn.
    if (document.createElement("canvas").getContext("webgl2") === null) {
      throw new Error("No WebGL 2.");
    }
    const side = Math.max(place.parentElement.clientWidth, 600) * Math.min(devicePixelRatio, 2);
    const size = service === undefined ? undefined : sizeFor(facts.sizes, side * 1.5);
    await openPicture({
      address:
        size === undefined
          ? file
          : `${service}/full/${String(size[0])},${String(size[1])}/0/default.jpg`,
      width: facts.width,
      height: facts.height,
      ...(service === undefined ? {} : { service }),
    });
    still.hidden = true;
    place.hidden = false;
    map = L.map(place, {
      attributionControl: false,
      zoomControl: false,
      // Allmaps' layer follows one step of zoom at a time.
      zoomAnimationThreshold: 1,
      zoomAnimation: !calm,
      fadeAnimation: !calm,
      inertia: !calm,
      // The wheel scrolls the page until the map is being used.
      scrollWheelZoom: false,
      maxZoom: 20,
    });
    L.control
      .zoom({ zoomInTitle: facts.words.zoom_in, zoomOutTitle: facts.words.zoom_out })
      .addTo(map);
    L.tileLayer(facts.tiles.template, {
      maxNativeZoom: facts.tiles.maxZoom,
      maxZoom: 20,
      referrerPolicy: "strict-origin",
    }).addTo(map);
    const all = () => map.fitBounds(facts.bounds, { padding: [12, 12], animate: !calm });
    map.fitBounds(facts.bounds, { padding: [12, 12], animate: false });
    place.addEventListener("focusin", () => map.scrollWheelZoom.enable());
    place.addEventListener("focusout", () => map.scrollWheelZoom.disable());

    const layer = new WarpedMapLayer(undefined, { opacity: fade.valueAsNumber / 100 });
    layer.addTo(map);
    // Allmaps' own name for the scan; its tiles are cut in old-map-picture.js.
    const id = `${location.origin}${service ?? "/old-map"}`;
    layer.addImageInfos([
      {
        "@context": "http://iiif.io/api/image/3/context.json",
        id,
        type: "ImageService3",
        protocol: "http://iiif.io/api/image",
        profile: "level1",
        width: facts.width,
        height: facts.height,
        tiles: [{ width: facts.tileWidth, scaleFactors: facts.scaleFactors }],
      },
    ]);
    const first = new Promise((done, failed) => {
      map.on("firstmaptileloaded", done);
      setTimeout(() => failed(new Error("No part of the old map came.")), 60_000);
    });
    for (const sheet of facts.maps) {
      const order = /^polynomial([123])$/.exec(sheet.transformation)?.[1];
      layer.addGeoreferencedMap({
        "@context": "https://schemas.allmaps.org/map/2/context.json",
        type: "GeoreferencedMap",
        resource: { id, type: "ImageService3", width: facts.width, height: facts.height },
        gcps: sheet.points.map(([x, y, lng, lat]) => ({ resource: [x, y], geo: [lng, lat] })),
        resourceMask: sheet.outline,
        transformation:
          order === undefined
            ? { type: sheet.transformation }
            : { type: "polynomial", options: { order: Number(order) } },
      });
    }
    const show = () => {
      const now = fade.valueAsNumber;
      layer.setLayerOptions({ opacity: now / 100 });
      const words = facts.words.percent.replace("{n}", String(now));
      shown.textContent = words;
      fade.setAttribute("aria-valuetext", words);
    };
    fade.addEventListener("input", show);
    tools.querySelector("[data-all]").addEventListener("click", all);
    show();
    tools.hidden = false;
    await first;
    section.setAttribute("data-laid", "");
    say("ready");
  };
  lay().catch(giveUp);
}

for (const section of document.querySelectorAll("[data-old-map]")) start(section);
