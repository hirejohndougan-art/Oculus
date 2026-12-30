/**
 * A public map that moves (S-3120, D-1490), `/site/live-map.js`: put in place
 * of the server's own drawing on the full map, the map by year, a place's page
 * and a page's map of places. The pins are the page's own: every element of
 * the section with `data-at` (its list, or the drawing's links), read again
 * when the section says `oculus-map` (the map by year, at another year).
 *
 * Pins that would touch are one numbered pin that zooms in to them. A pin
 * opens a bubble with its name, its note and, where the page leads to the full
 * map, the pictures at it, asked of this site alone. A records map's pins are
 * its section's own (`records`), since its list is a page at a time; a tour's
 * are numbered, with its line and, when it says `oculus-here`, where the
 * visitor is (S-3121). It opens on most of its pins, a few far ones left for
 * "Show the whole map" (S-3380). Leaflet draws the tiles
 * of the install's map provider (D-179); nothing else is asked for anything.
 *
 * Bundled by scripts/bundle-old-map.mjs with Leaflet.
 */
import * as L from "leaflet";
import { mostOf } from "../src/map-opening.ts";

/** How close two pins may be, in pixels, before they are drawn as one. */
const TOUCHING = 40;

function start(section) {
  const facts = JSON.parse(section.getAttribute("data-live-map"));
  const { words } = facts;
  const frame = section.querySelector("[data-live-frame]");
  const place = section.querySelector("[data-live-place]");
  const find = section.querySelector("[data-live-find]");
  const kinds = [...section.querySelectorAll("[data-live-kind]")];
  const shown = section.querySelector("[data-live-shown]");
  const from = section.querySelector("[data-live-from]");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const say = (key, n) => words[key].replace("{n}", String(n));

  // A records map: any record's address is made from the first one its list links to.
  const listed = section.querySelector('.map-places a[href*="/records/"]')?.getAttribute("href");
  const recordAt = (id) => `${listed.slice(0, listed.indexOf("/records/"))}/records/${id}`;
  const read = () =>
    facts.records?.map(([lat, lng, id, approximate, title]) => ({
      at: L.latLng(lat, lng),
      title: title ?? words.one,
      named: title !== undefined,
      href: listed === undefined ? undefined : recordAt(id),
      note: approximate === 1 ? facts.approximate : "",
      id,
      approximate: approximate === 1,
      here: false,
    })) ??
    [...section.querySelectorAll("[data-at]")].flatMap((element) => {
      const [lat, lng] = element.getAttribute("data-at").split(",").map(Number);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
      const link = element.matches("a") ? element : element.querySelector("a[href]");
      const named = element.querySelector("title") ?? link;
      return [
        {
          element,
          at: L.latLng(lat, lng),
          // Its own words: an exhibit's page adds "opens in a new tab" to its links.
          title: [...(named?.childNodes ?? [])]
            .filter((n) => n.nodeType === 3)
            .map((n) => n.data)
            .join("")
            .trim(),
          link: link?.namespaceURI === "http://www.w3.org/1999/xhtml" ? link : undefined,
          href: link?.getAttribute("href") ?? undefined,
          note: element.querySelector(":scope > .muted")?.textContent.trim() ?? "",
          id: element.getAttribute("data-id") ?? undefined,
          kind: element.getAttribute("data-kind") ?? undefined,
          approximate: element.hasAttribute("data-approximate"),
          here: element.hasAttribute("data-here-pin"),
          number: element.getAttribute("data-number") ?? undefined,
          directions: element.querySelector(".tour-directions") ?? undefined,
          named: true,
        },
      ];
    });
  let points = read();
  if (points.length === 0 && !section.querySelector("[data-year-shown]")) return;

  section.setAttribute("data-live-on", "");
  frame.hidden = false;
  const map = L.map(place, {
    attributionControl: false,
    zoomControl: false,
    zoomAnimation: !calm,
    fadeAnimation: !calm,
    markerZoomAnimation: !calm,
    inertia: !calm,
    // The wheel scrolls the page until the map is being used.
    scrollWheelZoom: false,
    maxZoom: 19,
  });
  // At the bottom, where a pin's bubble rarely reaches.
  L.control
    .zoom({
      position: "bottomright",
      zoomInTitle: words.zoom_in,
      zoomOutTitle: words.zoom_out,
    })
    .addTo(map);
  L.tileLayer(facts.template, {
    maxNativeZoom: facts.maxZoom,
    maxZoom: 19,
    referrerPolicy: "strict-origin",
  }).addTo(map);
  place.addEventListener("focusin", () => map.scrollWheelZoom.enable());
  place.addEventListener("focusout", (event) => {
    if (!place.contains(event.relatedTarget)) map.scrollWheelZoom.disable();
  });

  const route =
    facts.route === undefined ? [] : facts.route.map(([lat, lng]) => L.latLng(lat, lng));
  if (route.length > 1) {
    // The site's own colors, from its stylesheet.
    for (const name of ["route-edge", "route"]) {
      L.polyline(route, { className: `live-${name}`, interactive: false }).addTo(map);
    }
  }
  const boundsOf = (of) => L.latLngBounds(of.map((p) => p.at));
  const fit = (of, animate) => {
    // One pin alone at the closest zoom would show a few yards of street.
    if (of.length > 0) {
      const bounds = boundsOf(of);
      for (const corner of route) bounds.extend(corner);
      map.fitBounds(bounds, {
        padding: [40, 40],
        maxZoom: facts.zoom ?? 16,
        animate: animate && !calm,
      });
    }
  };
  /** Where it opens: on most of its pins (S-3380), but a tour whole, and a place's own map with its place. */
  const opening = (of, animate) => {
    const whole = route.length > 1 || of.some((p) => p.here || p.number !== undefined);
    fit(whole ? of : mostOf(of), animate);
  };
  /** Those the find box and the kinds leave. */
  const wanted = () => {
    const text = (find?.value ?? "").trim().toLocaleLowerCase();
    const on = new Set(kinds.filter((k) => k.checked).map((k) => k.value));
    return points.filter(
      (p) =>
        (kinds.length === 0 || on.has(p.kind)) &&
        (text === "" || p.title.toLocaleLowerCase().includes(text)),
    );
  };

  const layer = L.layerGroup().addTo(map);
  /** The pin of each point now, drawn anew at each zoom. */
  const pinOf = new Map();
  /** The point the open bubble was opened from, whose pin is gone back to when it closes. */
  let opener;

  const node = (tag, name, text) => {
    const made = document.createElement(tag);
    if (name !== "") made.className = name;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  const linkTo = (p) => {
    // As the page has it, so it opens as it does there.
    if (p.link !== undefined) return p.link.cloneNode(true);
    const made = node(p.href === undefined ? "span" : "a", "", p.title);
    if (p.href !== undefined) made.href = p.href;
    return made;
  };

  const kept = new Map();
  /** What the full map says is at a pin (`at`), or of some records of a records map (`here`). */
  const picturesAt = (what, id) => {
    const address = `${from.getAttribute("action") ?? from.getAttribute("href")}?${what}=${id}`;
    const asked =
      kept.get(id) ??
      fetch(address, { headers: { accept: "text/html" }, credentials: "same-origin" })
        .then((answer) => {
          if (!answer.ok) throw new Error(`Answered ${String(answer.status)}.`);
          return answer.text();
        })
        .then((text) => {
          const part = new DOMParser()
            .parseFromString(text, "text/html")
            .querySelector("[data-at-pin]");
          if (part === null) throw new Error("Nothing at this pin.");
          return part;
        });
    kept.set(id, asked);
    asked.catch(() => kept.delete(id));
    return asked;
  };

  const open = (at, content, point, keyboard) => {
    opener = point;
    const popup = L.popup({
      minWidth: Math.min(300, place.clientWidth - 80),
      maxWidth: Math.min(340, place.clientWidth - 60),
      autoPanPadding: [12, 12],
    })
      .setLatLng(at)
      .setContent(content)
      .openOn(map);
    popup
      .getElement()
      ?.querySelector(".leaflet-popup-close-button")
      ?.setAttribute("aria-label", words.close);
    if (keyboard) content.querySelector("a")?.focus();
    return popup;
  };
  map.on("popupclose", () => {
    const inside = place.querySelector(".leaflet-popup")?.contains(document.activeElement);
    if (inside) (pinOf.get(opener) ?? place).focus({ preventScroll: true });
  });

  // Leaflet closes one by Escape only while the map itself has the focus.
  place.addEventListener("keydown", (event) => {
    if (event.key === "Escape") map.closePopup();
  });

  const openOne = (p, keyboard) => {
    const content = node("div", "live-popup");
    const title = node("p", "live-popup-title");
    title.append(linkTo(p));
    content.append(title);
    if (p.number !== undefined) title.prepend(`${p.number}. `);
    if (p.note !== "") content.append(node("p", "muted", p.note));
    if (p.directions !== undefined) {
      const row = node("p", "");
      row.append(p.directions.cloneNode(true));
      content.append(row);
    }
    const popup = open(p.at, content, p, keyboard);
    if (p.id === undefined || from === null) return;
    fill(popup, content, facts.records === undefined ? "at" : "here", p.id);
  };
  /** Puts what the full map answers in a bubble. */
  const fill = (popup, content, what, id, done) => {
    const waiting = node("p", "muted", words.loading);
    waiting.setAttribute("role", "status");
    content.append(waiting);
    picturesAt(what, id)
      .then((part) => {
        waiting.remove();
        done?.();
        content.append(...[...part.childNodes].map((n) => document.importNode(n, true)));
        if (!popup.isOpen()) return;
        // Its size is known at once: a card's picture keeps its shape while it loads.
        // Leaflet takes the content out and puts it back, which loses the focus.
        const focused = document.activeElement;
        popup.update();
        if (content.contains(focused)) focused.focus({ preventScroll: true });
      })
      .catch(() => {
        waiting.textContent = words.failed;
      });
  };
  /** Records at one spot: their cards, some at a time. */
  const openCards = (all, at, keyboard) => {
    const content = node("div", "live-popup live-popup-cards");
    const cards = node("div", "");
    const more = node("button", "");
    more.type = "button";
    content.append(cards, more);
    let drawn = 0;
    const next = () => {
      const some = all.slice(drawn, drawn + 12);
      drawn += some.length;
      more.hidden = true;
      fill(popup, cards, "here", some.map((p) => p.id).join(","), () => {
        more.hidden = drawn >= all.length;
        more.textContent = say("more_here", all.length - drawn);
      });
    };
    const popup = open(at, content, all[0], keyboard);
    more.addEventListener("click", next);
    next();
  };
  const openMany = (all, at, keyboard) => {
    if (facts.records !== undefined && from !== null) {
      openCards(all, at, keyboard);
      return;
    }
    const content = node("div", "live-popup");
    const list = node("ul", "live-popup-list");
    for (const p of all) {
      const row = node("li", "");
      if (p.id === undefined || from === null) row.append(linkTo(p));
      else {
        const pick = node("a", "", p.title);
        pick.href = p.href;
        pick.addEventListener("click", (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          openOne(p, true);
        });
        row.append(pick);
      }
      list.append(row);
    }
    content.append(list);
    open(at, content, all[0], keyboard);
  };

  const draw = () => {
    // A pin the keyboard is on is drawn anew: the focus goes to the one that has its point now.
    const focused = [...pinOf].find(([, pin]) => pin === document.activeElement)?.[0];
    layer.clearLayers();
    pinOf.clear();
    const zoom = map.getZoom();
    const groups = [];
    for (const p of wanted()) {
      const spot = map.project(p.at, zoom);
      // A tour's stops keep their numbers, however close.
      const near =
        p.number === undefined ? groups.find((g) => g.spot.distanceTo(spot) < TOUCHING) : undefined;
      if (near === undefined) groups.push({ spot, all: [p] });
      else near.all.push(p);
    }
    for (const { all } of groups) {
      const [first] = all;
      const one = all.length === 1;
      const bounds = boundsOf(all);
      const at = one ? first.at : bounds.getCenter();
      // Nothing to zoom in to: they stand on one spot, or the map is as close as it gets.
      const same =
        !one &&
        (zoom >= map.getMaxZoom() || bounds.getNorthEast().distanceTo(bounds.getSouthWest()) < 4);
      const size = one ? (first.here || first.number !== undefined ? 30 : 24) : 36;
      const look = one
        ? `live-pin${first.approximate ? " live-pin-approximate" : ""}${first.here ? " live-pin-here" : ""}`
        : "live-pin live-pin-many";
      const marker = L.marker(at, {
        icon: L.divIcon({
          className: look,
          iconSize: [size, size],
          html: one ? (first.number ?? "") : String(all.length),
        }),
        riseOnHover: true,
      }).addTo(layer);
      const element = marker.getElement();
      for (const p of all) pinOf.set(p, element);
      const label = one
        ? [first.number === undefined ? first.title : `${first.number}. ${first.title}`, first.note]
            .filter((t) => t !== "")
            .join(", ")
        : say(same ? "cluster_same" : "cluster", all.length);
      element.setAttribute("aria-label", label);
      element.title = one ? first.title : label;
      const choose = (keyboard) => {
        if (one) openOne(first, keyboard);
        else if (same) openMany(all, at, keyboard);
        else {
          if (keyboard) place.focus({ preventScroll: true });
          map.fitBounds(bounds, {
            padding: [50, 50],
            maxZoom: Math.max(zoom + 1, 19),
            animate: !calm,
          });
          // Apart by less than one step of zoom shows: always at least one step closer.
          if (map.getBoundsZoom(bounds, false, L.point(50, 50)) <= zoom) map.setView(at, zoom + 1);
        }
      };
      marker.on("click", () => choose(false));
      element.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        choose(true);
      });
    }
    if (focused !== undefined) (pinOf.get(focused) ?? place).focus({ preventScroll: true });
  };

  /** The list keeps to what the map shows. */
  const narrow = () => {
    const left = wanted();
    if (find !== null) {
      const on = new Set(left.map((p) => p.element));
      for (const p of points) p.element.hidden = !on.has(p.element);
      shown.textContent = say("shown", left.length);
    }
    map.closePopup();
    draw();
    return left;
  };

  opening(points, false);
  if (points.length === 0) map.setView([0, 0], 1);
  map.on("zoomend", draw);
  narrow();

  let wait;
  /** To what was found; with nothing asked for, back to where it opened. */
  const go = () => {
    const left = narrow();
    if (find.value.trim() === "") opening(left, true);
    else fit(left, true);
  };
  find?.addEventListener("input", () => {
    clearTimeout(wait);
    wait = setTimeout(go, 300);
  });
  find?.form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(wait);
    go();
  });
  for (const kind of kinds) kind.addEventListener("change", narrow);
  section.querySelector("[data-live-whole]").addEventListener("click", () => fit(wanted(), true));

  const full = section.querySelector("[data-live-full]");
  if (document.fullscreenEnabled === true) {
    full.hidden = false;
    full.addEventListener("click", () => {
      const done =
        document.fullscreenElement === frame
          ? document.exitFullscreen()
          : frame.requestFullscreen();
      done.catch(() => {
        full.hidden = true;
      });
    });
    frame.addEventListener("fullscreenchange", () => {
      full.textContent = document.fullscreenElement === frame ? words.full_off : words.full;
    });
  }
  new ResizeObserver(() => map.invalidateSize({ animate: false })).observe(place);

  // Where the visitor is, on a tour that was asked to show it; the view stays theirs.
  let me;
  section.addEventListener("oculus-here", ({ detail }) => {
    me?.remove();
    me = undefined;
    if (detail === null) return;
    me = L.marker([detail.lat, detail.lng], {
      icon: L.divIcon({ className: "live-me", iconSize: [20, 20] }),
      interactive: false,
      keyboard: false,
    }).addTo(map);
    me.getElement().setAttribute("role", "img");
    me.getElement().setAttribute("aria-label", words.me);
  });

  // Another year: the same view, with that year's pins.
  section.addEventListener("oculus-map", () => {
    const none = points.length === 0;
    points = read();
    narrow();
    if (none) opening(points, false);
  });
}

for (const section of document.querySelectorAll("[data-live-map]:not([data-live-on])")) {
  try {
    start(section);
  } catch (error) {
    // The server's own drawing stays.
    console.error("The moving map couldn't start.", error);
    section.removeAttribute("data-live-on");
    section.querySelector("[data-live-frame]").hidden = true;
  }
}
