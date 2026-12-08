/**
 * Deep zoom on the public item page (T-058d, D-163): a small viewer written
 * here and served as it is (`scriptAsset`) from the site's own host at
 * `/site/zoom.js`, loaded only by an item page that shows an image
 * (`script-src 'self'`).
 *
 * For each `figure.zoom[data-zoom]` it puts a viewing area in place of the
 * plain picture, with Zoom in, Zoom out and Fit buttons and a status line,
 * and draws the visible part of the image from the file's IIIF Image API
 * tiles (T-058c3, D-136: `<region>/<width>,/0/default.jpg`, regions of the
 * listed tile width times a listed scale factor, so every request is one
 * the service lists). It moves by dragging (mouse, finger or stylus), the
 * arrow keys, or the buttons; it zooms by the buttons, + and −, a double
 * click or tap, pinching, or Ctrl and the wheel (a plain wheel still
 * scrolls the page). 0 fits the image again.
 *
 * It reads only the figure's data attributes (checked: a service path on
 * this host and whole-number sizes), adds no request but image tiles from
 * that path, and sets positions only through the CSS object model (the page
 * policy allows no inline style markup). Without it the page shows the
 * plain picture and its download link (WCAG 2.1 AA: nothing needs the
 * script).
 *
 * An item with several pictures (`.item-images[data-gallery]`) becomes one
 * viewer you flip through (John, 2026-12-07): one picture at a time, with
 * Previous and Next and a row of small pictures to choose from; without the
 * script every picture shows, as before.
 */
export const ZOOM_SCRIPT = `"use strict";
(function () {
  var MAX_SCALE = 2, MAX_TILES = 96, SERVICE = /^(?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?\\/records\\/[0-9a-f-]{36}\\/files\\/[0-9a-f-]{36}\\/iiif$/;
  // Once a tile fails, no viewer on the page asks for more (S-181): on a host
  // where each request is a process of its own and images are made in
  // process (no tiles), a page of scans would otherwise send a hundred
  // requests the host refuses, taking the pictures down with them.
  var tilesOff = false;
  var FILE = /^(?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?\\/records\\/[0-9a-f-]{36}\\/files\\/[0-9a-f-]{36}$/;
  function whole(value) {
    return /^[1-9][0-9]{0,5}$/.test(value || "") ? Number(value) : 0;
  }
  function viewer(figure) {
    var service = figure.getAttribute("data-zoom") || "";
    var W = whole(figure.getAttribute("data-width"));
    var H = whole(figure.getAttribute("data-height"));
    var T = whole(figure.getAttribute("data-tile"));
    var factors = (figure.getAttribute("data-factors") || "").split(",").map(whole).filter(function (f) { return f > 0; });
    factors.sort(function (a, b) { return a - b; });
    var picture = figure.querySelector("img");
    // The original file (S-181), for when the image service can't make the
    // picture (a host where images are made in process refuses large ones):
    // only a file of a record on this same host, never another address.
    var original = "";
    try {
      var o = new URL(figure.getAttribute("data-original") || "", location.href);
      if (o.origin === location.origin && FILE.test(o.pathname) && !o.search && !o.hash) original = o.pathname;
    } catch (e) {
      original = "";
    }
    function fallBack(img) {
      if (!original) return;
      if (!img.getAttribute("data-fell-back")) {
        img.setAttribute("data-fell-back", "1");
        img.src = original;
        return;
      }
      // The original failed too: a busy shared host refuses requests past
      // its limit, so it is asked again twice, a few seconds apart, then left.
      var tries = whole(img.getAttribute("data-tries")) + 1;
      if (tries > 2) return;
      img.setAttribute("data-tries", String(tries));
      setTimeout(function () { img.src = original + "?try=" + tries; }, 1500 * tries);
    }
    if (picture) {
      picture.addEventListener("error", function () { fallBack(picture); });
      if (picture.complete && picture.naturalWidth === 0 && picture.getAttribute("src")) fallBack(picture);
    }
    if (!SERVICE.test(service) || !W || !H || !T || factors.length === 0 || !picture) return;

    var view = document.createElement("div");
    view.className = "zoom-view";
    view.tabIndex = 0;
    view.setAttribute("role", "group");
    view.setAttribute("aria-roledescription", "zoomable image");
    view.setAttribute("aria-label", (picture.alt || "Image") + ". Zoom with the buttons or the + and − keys; move with the arrow keys or by dragging.");
    var under = document.createElement("img");
    under.className = "zoom-under";
    under.alt = "";
    under.draggable = false;
    under.addEventListener("error", function () { fallBack(under); });
    under.src = picture.getAttribute("src");
    var layer = document.createElement("div");
    layer.className = "zoom-layer";
    view.appendChild(under);
    view.appendChild(layer);

    var tools = document.createElement("div");
    tools.className = "zoom-tools";
    function button(text) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      tools.appendChild(b);
      return b;
    }
    var zoomIn = button("Zoom in"), zoomOut = button("Zoom out"), fitButton = button("Fit");
    var status = document.createElement("span");
    status.className = "zoom-status";
    status.setAttribute("aria-live", "polite");
    tools.appendChild(status);

    figure.insertBefore(view, picture);
    figure.insertBefore(tools, picture);
    picture.hidden = true;

    var scale = 0, x = 0, y = 0, tiles = {};
    function box() {
      var r = view.getBoundingClientRect();
      return { w: Math.max(1, r.width), h: Math.max(1, r.height), left: r.left, top: r.top };
    }
    function fit() {
      var b = box();
      return Math.min(b.w / W, b.h / H);
    }
    function most() {
      return Math.max(fit(), MAX_SCALE);
    }
    function clamp() {
      var b = box(), vw = b.w / scale, vh = b.h / scale;
      x = vw >= W ? (W - vw) / 2 : Math.max(0, Math.min(W - vw, x));
      y = vh >= H ? (H - vh) / 2 : Math.max(0, Math.min(H - vh, y));
    }
    function place(element, left, top, width, height) {
      element.style.left = left + "px";
      element.style.top = top + "px";
      element.style.width = width + "px";
      element.style.height = height + "px";
    }
    function factorFor() {
      // The coarsest listed factor still sharp on this screen.
      var wanted = 1 / (scale * (window.devicePixelRatio || 1)), chosen = factors[0];
      for (var i = 0; i < factors.length; i++) if (factors[i] <= wanted) chosen = factors[i];
      return chosen;
    }
    function draw() {
      if (scale < fit()) scale = fit();
      if (scale > most()) scale = most();
      clamp();
      var b = box();
      place(under, -x * scale, -y * scale, W * scale, H * scale);
      // Tiles only once the picture underneath is no longer sharp enough:
      // never at the whole-image view, never once it is the original file.
      var onScreen = W * scale * (window.devicePixelRatio || 1);
      // The original file underneath (a direct picture, S-185, or a fallback) is as sharp as it gets.
      var sharp =
        under.getAttribute("data-fell-back") || figure.getAttribute("data-direct")
          ? W
          : whole(picture.getAttribute("width"));
      var noTiles = tilesOff || onScreen <= sharp * 1.05;
      var f = factorFor(), R = T * f, wanted = {}, count = 0;
      var i0 = Math.max(0, Math.floor(x / R)), i1 = Math.min(Math.ceil(W / R) - 1, Math.floor((x + b.w / scale) / R));
      var j0 = Math.max(0, Math.floor(y / R)), j1 = Math.min(Math.ceil(H / R) - 1, Math.floor((y + b.h / scale) / R));
      // None asked for (the cleanup below removes any shown): see noTiles.
      if (noTiles) j1 = j0 - 1;
      for (var j = j0; j <= j1; j++) {
        for (var i = i0; i <= i1 && count < MAX_TILES; i++) {
          var rx = i * R, ry = j * R, rw = Math.min(R, W - rx), rh = Math.min(R, H - ry);
          var url = service + "/" + rx + "," + ry + "," + rw + "," + rh + "/" + Math.ceil(rw / f) + ",/0/default.jpg";
          var tile = tiles[url];
          if (!tile) {
            tile = document.createElement("img");
            tile.className = "zoom-tile";
            tile.alt = "";
            tile.draggable = false;
            // A tile the server can't make (S-181: a host where images are
            // made in process makes no zoom tiles) is hidden, never shown
            // broken: the picture underneath stays in view, only less sharp.
            tile.onerror = function () { this.style.visibility = "hidden"; tilesOff = true; };
            tile.src = url;
            tiles[url] = tile;
          }
          if (tile.parentNode !== layer) layer.appendChild(tile);
          place(tile, (rx - x) * scale, (ry - y) * scale, rw * scale, rh * scale);
          wanted[url] = true;
          count++;
        }
      }
      for (var key in tiles) {
        if (!wanted[key]) {
          if (tiles[key].parentNode === layer) layer.removeChild(tiles[key]);
          delete tiles[key];
        }
      }
      var shown = Math.round((scale / fit()) * 100);
      status.textContent = shown <= 100 ? "Whole image" : "Zoomed to " + shown + "%";
      zoomOut.disabled = scale <= fit();
      fitButton.disabled = scale <= fit();
      zoomIn.disabled = scale >= most();
      if (scale > fit()) view.classList.add("zoomed");
      else view.classList.remove("zoomed");
    }
    function zoomAt(k, cx, cy) {
      var b = box();
      if (cx === undefined) { cx = b.w / 2; cy = b.h / 2; }
      var ix = x + cx / scale, iy = y + cy / scale;
      scale = Math.max(fit(), Math.min(most(), scale * k));
      x = ix - cx / scale;
      y = iy - cy / scale;
      draw();
    }
    function pan(dx, dy) {
      x -= dx / scale;
      y -= dy / scale;
      draw();
    }
    zoomIn.addEventListener("click", function () { zoomAt(2); });
    zoomOut.addEventListener("click", function () { zoomAt(0.5); });
    fitButton.addEventListener("click", function () { scale = fit(); draw(); });
    view.addEventListener("keydown", function (event) {
      var b = box(), step = 0.2;
      switch (event.key) {
        case "+": case "=": zoomAt(2); break;
        case "-": case "_": zoomAt(0.5); break;
        case "0": scale = fit(); draw(); break;
        case "ArrowLeft": pan(b.w * step, 0); break;
        case "ArrowRight": pan(-b.w * step, 0); break;
        case "ArrowUp": pan(0, b.h * step); break;
        case "ArrowDown": pan(0, -b.h * step); break;
        default: return;
      }
      event.preventDefault();
    });
    var pointers = {}, held = 0, spread = 0;
    function points() {
      var list = [];
      for (var id in pointers) list.push(pointers[id]);
      return list;
    }
    function apart(list) {
      return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
    }
    view.addEventListener("pointerdown", function (event) {
      if (event.button !== undefined && event.button > 0) return;
      if (view.setPointerCapture) view.setPointerCapture(event.pointerId);
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      held++;
      if (held === 2) spread = apart(points());
    });
    view.addEventListener("pointermove", function (event) {
      var last = pointers[event.pointerId];
      if (!last) return;
      var now = { x: event.clientX, y: event.clientY };
      if (held === 1) {
        pan(now.x - last.x, now.y - last.y);
        pointers[event.pointerId] = now;
      } else if (held === 2) {
        pointers[event.pointerId] = now;
        var list = points(), d = apart(list), b = box();
        if (spread > 0 && d > 0) zoomAt(d / spread, (list[0].x + list[1].x) / 2 - b.left, (list[0].y + list[1].y) / 2 - b.top);
        spread = d;
      }
    });
    function release(event) {
      if (!pointers[event.pointerId]) return;
      delete pointers[event.pointerId];
      held = Math.max(0, held - 1);
      spread = held === 2 ? apart(points()) : 0;
    }
    view.addEventListener("pointerup", release);
    view.addEventListener("pointercancel", release);
    view.addEventListener("dblclick", function (event) {
      var b = box();
      zoomAt(2, event.clientX - b.left, event.clientY - b.top);
    });
    view.addEventListener("wheel", function (event) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      var b = box();
      zoomAt(event.deltaY < 0 ? 1.25 : 0.8, event.clientX - b.left, event.clientY - b.top);
    }, { passive: false });
    window.addEventListener("resize", function () { draw(); });
    // Shown again in a gallery (it had no size while hidden): fit afresh.
    figure.addEventListener("zoomshow", function () { scale = fit(); draw(); });
    scale = fit();
    draw();
  }
  var figures = document.querySelectorAll("figure.zoom[data-zoom]");
  for (var n = 0; n < figures.length; n++) viewer(figures[n]);
  // Several pictures: one at a time, flipped through (John, 2026-12-07).
  var galleries = document.querySelectorAll(".item-images[data-gallery]");
  for (var g = 0; g < galleries.length; g++) (function (gallery) {
    var figs = gallery.querySelectorAll("figure.zoom");
    var pager = gallery.querySelector(".gallery-pager");
    if (figs.length < 2 || !pager) return;
    var status = pager.querySelector(".gallery-status");
    var picks = pager.querySelectorAll("button[data-show]");
    var current = 0;
    function show(i) {
      current = (i + figs.length) % figs.length;
      for (var k = 0; k < figs.length; k++) figs[k].hidden = k !== current;
      for (var p = 0; p < picks.length; p++) picks[p].setAttribute("aria-current", p === current ? "true" : "false");
      if (status) status.textContent = "Image " + (current + 1) + " of " + figs.length;
      figs[current].dispatchEvent(new Event("zoomshow"));
    }
    var steps = pager.querySelectorAll("button[data-step]");
    for (var s = 0; s < steps.length; s++) steps[s].addEventListener("click", function () {
      show(current + (this.getAttribute("data-step") === "-1" ? -1 : 1));
    });
    for (var q = 0; q < picks.length; q++) picks[q].addEventListener("click", function () {
      show(whole(String(Number(this.getAttribute("data-show")) + 1)) - 1);
    });
    // A small picture the image service can't make: the original instead.
    var smalls = pager.querySelectorAll("img[data-original]");
    for (var t = 0; t < smalls.length; t++) smalls[t].addEventListener("error", function () {
      var o = this.getAttribute("data-original") || "";
      try {
        var u = new URL(o, location.href);
        if (u.origin === location.origin && FILE.test(u.pathname) && this.getAttribute("src") !== u.pathname) this.src = u.pathname;
      } catch (e) {}
    });
    pager.hidden = false;
    show(0);
  })(galleries[g]);
})();
`;
