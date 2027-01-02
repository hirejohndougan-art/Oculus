/**
 * Deep zoom on the public item page (T-058d, D-163; S-429): a small viewer
 * written here and served as it is (`scriptAsset`) from the site's own host
 * at `/site/zoom.js`, loaded only by an item page that shows an image
 * (`script-src 'self'`).
 *
 * The page shows each picture as a plain image with its controls on it
 * (Previous and Next, "1 of 2", Zoom and Download), all in the HTML. This
 * script only adds to that: it unhides the Zoom button, and when Zoom is
 * pressed it builds a viewing area with its own copy of the picture, and
 * once that copy has loaded shows it in a large overlay over the dimmed page
 * (S-625): a modal `<dialog>`, so the browser keeps the keyboard inside it;
 * its Close button and Escape close it, the keyboard goes
 * back to the Zoom button of the picture last shown. It fills the window,
 * dark behind the picture, with the picture's title, words and source beside
 * it (under it on a phone), the other pictures with it, and Previous and Next,
 * which flip the page's pictures too (S-2740, John, 2026-12-27). A visitor may
 * turn, flip and tilt it to look (S-2790): only here, never kept or sent. A picture drawn with a recipe has
 * no tiles: the overlay shows it larger, without zooming. In a browser
 * without `<dialog>` the area takes the plain image's place on the page. If anything fails (the picture can't be made, the area
 * has no size) the plain image stays, the Zoom button is taken away, and
 * the reason is written to the browser console and to the figure's
 * `data-zoom-failed` attribute: the picture is never replaced by an empty
 * box.
 *
 * The viewing area draws the visible part of the image from the file's IIIF
 * Image API tiles (T-058c3, D-136: `<region>/<width>,/0/default.jpg`,
 * regions of the listed tile width times a listed scale factor, so every
 * request is one the service lists). It moves by dragging (mouse, finger or
 * stylus), the arrow keys, or the buttons; it zooms by its + and - buttons,
 * the keys, a double click or tap, pinching, or Ctrl and the wheel (a plain
 * wheel still scrolls the page). 0 fits the image again; Escape closes it.
 *
 * It reads only the figure's data attributes (checked: a service path on
 * this host and whole-number sizes), adds no request but image tiles from
 * that path, and sets positions only through the CSS object model (the page
 * policy allows no inline style markup). Its words come from the page
 * (`data-w-*` on `.item-images`), so any language works. Without it the page
 * shows the plain picture and its download link (WCAG 2.1 AA: nothing needs
 * the script).
 *
 * An item with several pictures (`.item-images[data-gallery]`) becomes one
 * viewer you flip through (John, 2026-12-07): one picture at a time, with
 * Previous and Next on the picture (links to the neighbouring picture
 * without the script) and a row of small pictures to choose from; without
 * the script every picture shows, as before.
 */
export const ZOOM_SCRIPT = `"use strict";
(function () {
  var MAX_SCALE = 2, MAX_TILES = 96, SERVICE = /^(?:(?:\\/[a-z0-9]+(?:-[a-z0-9]+)*){1,5}\\/touch|\\/[a-z0-9]+(?:-[a-z0-9]+)*)?\\/records\\/[0-9a-f-]{36}\\/files\\/[0-9a-f-]{36}\\/iiif$/;
  // A few tiles at a time, the middle of the view first (S-3820): each one is
  // made when it is asked for, and a host makes only a few at once, so asking
  // for a whole view together had some refused. One refused is asked for
  // twice more, a little later.
  var AT_ONCE = 3, AGAIN = [2000, 6000];
  // Once a tile fails all its tries and none has ever come, no viewer on the
  // page asks for more (S-181): on a host where each request is a process of
  // its own and images are made in process (no tiles), a page of scans would
  // otherwise send a hundred requests the host refuses, taking the pictures
  // down with them.
  var tilesOff = false, tilesCame = false, asking = 0, line = [];
  function askTiles() {
    while (!tilesOff && asking < AT_ONCE && line.length) {
      var tile = line.shift();
      if (!tile.parentNode || tile.asked) continue;
      tile.asked = tile.busy = true;
      asking++;
      tile.src = tile.getAttribute("data-src");
    }
  }
  function newTile(url) {
    var tile = document.createElement("img"), tries = 0;
    tile.className = "zoom-tile";
    tile.alt = "";
    tile.draggable = false;
    tile.setAttribute("data-src", url);
    tile.onload = function () {
      asking--;
      tile.busy = false;
      tilesCame = true;
      tile.style.visibility = "";
      askTiles();
    };
    // A tile the server can't make is hidden, never shown broken: the
    // picture underneath stays in view, only less sharp.
    tile.onerror = function () {
      asking--;
      tile.busy = false;
      tile.style.visibility = "hidden";
      if (tries < AGAIN.length) {
        setTimeout(function () {
          tile.asked = false;
          if (tile.parentNode) line.push(tile);
          askTiles();
        }, AGAIN[tries]);
      } else if (!tilesCame) tilesOff = true;
      tries++;
      askTiles();
    };
    return tile;
  }
  // Out of view: its turn goes to another, and a request still on its way is given up.
  function dropTile(tile) {
    if (tile.parentNode) tile.parentNode.removeChild(tile);
    tile.onload = tile.onerror = null;
    if (tile.busy) {
      asking--;
      tile.busy = false;
      tile.removeAttribute("src");
    }
  }
  var FILE = /^(?:(?:\\/[a-z0-9]+(?:-[a-z0-9]+)*){1,5}\\/touch|\\/[a-z0-9]+(?:-[a-z0-9]+)*)?\\/records\\/[0-9a-f-]{36}\\/files\\/[0-9a-f-]{36}$/;
  function whole(value) {
    return /^[1-9][0-9]{0,5}$/.test(value || "") ? Number(value) : 0;
  }
  var ICONS = {
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    close: "M6 6l12 12M18 6L6 18",
    previous: "M15 6l-6 6 6 6",
    next: "M9 6l6 6-6 6"
  };
  function icon(path) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "22");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", path);
    svg.appendChild(p);
    return svg;
  }
  // A word the page gave, else English.
  function word(figure, name, fallback) {
    var host = figure.closest ? figure.closest(".item-images") : null;
    return (host && host.getAttribute("data-w-" + name)) || fallback;
  }
  // The larger picture's overlay (S-625), one for the page, made when first needed.
  var MODAL = typeof HTMLDialogElement === "function" && typeof HTMLDialogElement.prototype.showModal === "function";
  var viewers = [], flips = [];
  var overlay = null;
  // The picture asked for: one that finishes loading after another was asked for never shows.
  var wanted = null;
  function entryOf(list, figure) {
    for (var i = 0; i < list.length; i++) if (list[i].figures.indexOf(figure) !== -1) return list[i];
    return null;
  }
  function overlayButton(path, label) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pic-btn";
    b.setAttribute("aria-label", label);
    b.appendChild(icon(path));
    return b;
  }
  function makeOverlay(figure) {
    var dialog = document.createElement("dialog");
    dialog.className = "zoom-overlay";
    dialog.setAttribute("aria-label", word(figure, "larger", "Larger picture"));
    var bar = document.createElement("div");
    bar.className = "overlay-bar";
    var close = overlayButton(ICONS.close, word(figure, "close-larger", "Close the larger picture"));
    close.classList.add("overlay-close");
    var place = document.createElement("div");
    place.className = "overlay-stage";
    bar.appendChild(close);
    dialog.appendChild(bar);
    dialog.appendChild(place);
    document.body.appendChild(dialog);
    var shut = document.createElement("span");
    shut.className = "overlay-close-word";
    shut.setAttribute("aria-hidden", "true");
    shut.textContent = word(figure, "close", "Close");
    close.insertBefore(shut, close.firstChild);
    var made = { dialog: dialog, close: close, place: place, figure: figure, panel: null };
    close.addEventListener("click", function () { dialog.close(); });
    // A click outside: on the dialog element itself (its backdrop), pressed
    // there too, so a drag of the picture that ends outside doesn't close it.
    var pressed = false;
    dialog.addEventListener("pointerdown", function (event) { pressed = event.target === dialog; });
    dialog.addEventListener("click", function (event) {
      if (pressed && event.target === dialog) dialog.close();
      pressed = false;
    });
    // Closed by the button, Escape or a click outside: one way out.
    dialog.addEventListener("close", function () {
      wanted = null;
      while (place.firstChild) place.removeChild(place.firstChild);
      place.removeAttribute("aria-busy");
      // The Zoom button of the picture the page now shows.
      var flip = entryOf(flips, made.figure);
      var shown = flip ? flip.shown() : made.figure;
      var back = shown.querySelector("[data-zoom-open]");
      if (back && !back.hidden) back.focus();
    });
    return made;
  }
  // Beside it stands its story (S-2740): its title, words and source, and
  // the other pictures with it. An exhibit's photo has one of its own
  // (figure.story, from /site/exhibit.js); on an item's page it is the page's.
  function storyOf(figure) {
    if (figure.story) return figure.story;
    var name = document.querySelector("main h1");
    var said = document.querySelector(".item-description, .item-story p");
    var picture = figure.querySelector(".zoom-picture");
    var flip = entryOf(flips, figure);
    figure.story = {
      title: ((name && name.textContent) || (picture && picture.getAttribute("alt")) || "").trim(),
      text: clip(said && said.textContent),
      thumbs: flip ? flip.thumbs() : [],
      at: function () { return flip ? flip.figures.indexOf(figure) : 0; },
      go: function (n) { if (flip) showLarger(flip.pick(n)); }
    };
    return figure.story;
  }
  function clip(text) {
    text = (text || "").replace(/\\s+/g, " ").trim();
    return text.length > 600 ? text.slice(0, 597).replace(/\\s+\\S*$/, "") + "\\u2026" : text;
  }
  function element(tag, name, text) {
    var e = document.createElement(tag);
    if (name) e.className = name;
    if (text) e.textContent = text;
    return e;
  }
  // Turning it to look (S-2790): quarter turns and a mirroring as seen, and an
  // angle by hand. Kept only while the photo is up: nothing is sent or saved.
  function asIs() { return { m: [1, 0, 0, 1], angle: 0 }; }
  function lookOf(figure) {
    var t = figure.turned || asIs(), r = (t.angle * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), m = t.m;
    return [c * m[0] - s * m[1], s * m[0] + c * m[1], c * m[2] - s * m[3], s * m[2] + c * m[3]];
  }
  function reach(v, w, h) {
    return { w: Math.abs(v[0]) * w + Math.abs(v[2]) * h, h: Math.abs(v[1]) * w + Math.abs(v[3]) * h };
  }
  function matrixOf(v, k) {
    var n = v.map(function (one) { return Math.round(one * k * 1e6) / 1e6; });
    return n[0] === 1 && n[1] === 0 && n[2] === 0 && n[3] === 1 ? "" : "matrix(" + n.join(",") + ",0,0)";
  }
  function turnPlain(figure) {
    var shown = overlay && overlay.place.querySelector(".overlay-plain");
    if (!shown) return;
    var b = overlay.place.getBoundingClientRect(), seen = (shown.getAttribute("viewBox") || "").split(" ").map(Number);
    var w = seen[2] || shown.naturalWidth || Number(shown.getAttribute("width")) || 1;
    var h = seen[3] || shown.naturalHeight || Number(shown.getAttribute("height")) || 1;
    var v = lookOf(figure), r = reach(v, w, h);
    // As large as fits, turned as it is.
    shown.style.transform = matrixOf(v, Math.min(b.width / r.w, b.height / r.h) / Math.min(b.width / w, b.height / h) || 1);
  }
  function turnTo(change) {
    var figure = overlay.figure;
    if (!figure.turned) figure.turned = asIs();
    var one = entryOf(viewers, figure);
    if (one && !one.failed()) one.turn(function () { change(figure.turned); });
    else {
      change(figure.turned);
      turnPlain(figure);
    }
    tellTurn(figure);
  }
  function tellTurn(figure) {
    var hand = overlay.panel.hand, angle = (figure.turned || asIs()).angle;
    var said = word(figure, "turn-degrees", "{n} degrees").replace("{n}", String(angle));
    hand.value = String(angle);
    hand.setAttribute("aria-valuetext", said);
    overlay.panel.degrees.textContent = said;
  }
  function makeTurn(figure, panel) {
    var box = element("div", "story-turn"), row = element("div", "turn-steps");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", word(figure, "turn-photo", "Turn the photo"));
    [
      ["turn-left", "Turn left", "M4 5v5h5M4.6 10A8 8 0 1 1 4 14", function (t) { var m = t.m; t.m = [m[1], -m[0], m[3], -m[2]]; }],
      ["turn-right", "Turn right", "M20 5v5h-5M19.4 10A8 8 0 1 0 20 14", function (t) { var m = t.m; t.m = [-m[1], m[0], -m[3], m[2]]; }],
      ["turn-flip", "Flip", "M12 3v18M9 7L3 17h6zM15 7l6 10h-6z", function (t) { var m = t.m; t.m = [-m[0], m[1], -m[2], m[3]]; t.angle = -t.angle || 0; }]
    ].forEach(function (one) {
      var b = element("button");
      b.type = "button";
      b.appendChild(icon(one[2]));
      b.appendChild(element("span", "", word(figure, one[0], one[1])));
      b.addEventListener("click", function () { turnTo(one[3]); });
      row.appendChild(b);
    });
    var label = element("label", "turn-hand", word(figure, "turn-hand", "Turn by hand"));
    panel.degrees = element("span");
    panel.degrees.setAttribute("aria-hidden", "true");
    panel.hand = element("input");
    panel.hand.type = "range";
    panel.hand.min = "-45";
    panel.hand.max = "45";
    panel.hand.addEventListener("input", function () {
      var angle = Number(panel.hand.value) || 0;
      turnTo(function (t) { t.angle = angle; });
    });
    label.appendChild(panel.degrees);
    label.appendChild(panel.hand);
    var restore = element("button", "turn-restore", word(figure, "turn-restore", "Restore"));
    restore.type = "button";
    restore.addEventListener("click", function () { turnTo(function (t) { t.m = [1, 0, 0, 1]; t.angle = 0; }); });
    box.appendChild(row);
    box.appendChild(label);
    box.appendChild(restore);
    box.appendChild(element("p", "", word(figure, "turn-note", "This only changes what you see. Nothing is saved.")));
    panel.box.appendChild(box);
  }
  window.addEventListener("resize", function () {
    if (overlay && overlay.dialog.open) turnPlain(overlay.figure);
  });
  function makePanel(figure, story) {
    var panel = { box: element("div", "overlay-story"), words: element("div", "story-words"), picks: [] };
    panel.box.appendChild(panel.words);
    makeTurn(figure, panel);
    if (story.thumbs.length > 1) {
      panel.count = element("p", "overlay-count");
      panel.count.setAttribute("aria-live", "polite");
      panel.box.appendChild(panel.count);
      var list = element("ul", "story-thumbs");
      story.thumbs.forEach(function (source, n) {
        var item = element("li"), b = element("button"), img = typeof source === "string" ? element("img") : source;
        b.type = "button";
        b.setAttribute("aria-label", word(figure, "show", "Show image {n} of {total}").replace("{n}", String(n + 1)).replace("{total}", String(story.thumbs.length)));
        if (img !== source) {
          img.alt = "";
          img.src = source;
        }
        b.appendChild(img);
        b.addEventListener("click", function () { move(n); });
        item.appendChild(b);
        list.appendChild(item);
        panel.picks.push(b);
      });
      panel.box.appendChild(list);
      var steps = element("div", "story-steps");
      [[-1, "previous", "Previous"], [1, "next", "Next"]].forEach(function (one) {
        var b = element("button", "story-" + one[1]);
        b.type = "button";
        b.setAttribute("aria-label", word(figure, one[1], one[2] + " image"));
        b.appendChild(element("span", "", word(figure, "story-" + one[1], one[2])));
        b.insertBefore(icon(ICONS[one[1]]), one[0] < 0 ? b.firstChild : null);
        b.addEventListener("click", function () { move(storyOf(wanted || overlay.figure).at() + one[0]); });
        steps.appendChild(b);
      });
      panel.box.appendChild(steps);
    }
    return panel;
  }
  // To another of the pictures it stands with.
  function move(n) {
    var story = storyOf(overlay.figure), many = story.thumbs.length;
    if (many > 1) story.go((n + many) % many);
  }
  function tell(figure) {
    var story = storyOf(figure);
    if (!overlay.panel) {
      overlay.panel = makePanel(figure, story);
      overlay.dialog.appendChild(overlay.panel.box);
    }
    var panel = overlay.panel, words = panel.words;
    while (words.firstChild) words.removeChild(words.firstChild);
    words.appendChild(element("h2", "", story.title));
    if (story.text) words.appendChild(element("p", "", story.text));
    if (story.by) words.appendChild(element("p", "", story.by));
    if (story.link && !story.link.href) words.appendChild(element("p", "", story.link.text));
    else if (story.link) {
      var line = element("p"), a = element("a", "", story.link.text);
      a.href = story.link.href;
      a.target = "_blank";
      a.rel = "noopener";
      a.appendChild(element("span", "visually-hidden", " " + word(figure, "new-tab", "")));
      line.appendChild(a);
      words.appendChild(line);
    }
    panel.box.scrollTop = 0;
    tellTurn(figure);
    if (!panel.count) return;
    panel.count.textContent = word(figure, "status", "Image {n} of {total}").replace("{n}", String(story.at() + 1)).replace("{total}", String(panel.picks.length));
    panel.picks.forEach(function (b, n) {
      b.setAttribute("aria-current", n === story.at() ? "true" : "false");
      // Only the row of small pictures moves, never the page.
      if (n === story.at()) {
        var row = b.parentNode.parentNode;
        row.scrollLeft = b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2;
      }
    });
  }
  // Pressed in the story: the keyboard stays there while the picture changes.
  function telling() {
    return !!(overlay && overlay.panel && overlay.panel.box.contains(document.activeElement));
  }
  // Puts what shows a figure's picture in the overlay, opening it if it isn't.
  function present(figure, element) {
    if (!overlay) overlay = makeOverlay(figure);
    overlay.figure = figure;
    // Each photo comes up as it is kept, however it was turned before.
    figure.turned = null;
    while (overlay.place.firstChild) overlay.place.removeChild(overlay.place.firstChild);
    overlay.place.appendChild(element);
    overlay.place.removeAttribute("aria-busy");
    if (!overlay.dialog.open) overlay.dialog.showModal();
    tell(figure);
  }
  // A copy of a picture; a drawing's filters and clips are named by ID, so it gets its own.
  function copyOf(picture, end) {
    var copy = picture.cloneNode(true);
    copy.removeAttribute("loading");
    var named = copy.querySelectorAll("[id]");
    for (var i = 0; i < named.length; i++) {
      var old = named[i].id;
      var all = [copy].concat(Array.prototype.slice.call(copy.querySelectorAll("*")));
      for (var j = 0; j < all.length; j++) {
        for (var k = 0; k < all[j].attributes.length; k++) {
          var a = all[j].attributes[k];
          if (a.value === "url(#" + old + ")") a.value = "url(#" + old + end + ")";
        }
      }
      named[i].id = old + end;
    }
    return copy;
  }
  // The page's own picture, larger but without zoom: one drawn with a recipe, or one zoom failed for.
  function presentPlain(figure) {
    var picture = figure.querySelector(".zoom-picture");
    if (!picture) return;
    var copy = copyOf(picture, "-larger");
    copy.setAttribute("class", "overlay-plain");
    present(figure, copy);
    if (!telling()) overlay.close.focus();
  }
  function showLarger(figure) {
    wanted = figure;
    var one = entryOf(viewers, figure);
    if (one && !one.failed()) one.open();
    else presentPlain(figure);
  }
  function viewer(figure) {
    var service = figure.getAttribute("data-zoom") || "";
    var W = whole(figure.getAttribute("data-width"));
    var H = whole(figure.getAttribute("data-height"));
    var T = whole(figure.getAttribute("data-tile"));
    var factors = (figure.getAttribute("data-factors") || "").split(",").map(whole).filter(function (f) { return f > 0; });
    factors.sort(function (a, b) { return a - b; });
    var picture = figure.querySelector("img.zoom-picture");
    var stage = figure.querySelector(".zoom-stage");
    var opener = figure.querySelector("[data-zoom-open]");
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
    // Asks for the original instead; false when there is nothing more to try.
    function fallBack(img) {
      if (!original) return false;
      if (!img.getAttribute("data-fell-back")) {
        img.setAttribute("data-fell-back", "1");
        img.src = original;
        return true;
      }
      // The original failed too: a busy shared host refuses requests past
      // its limit, so it is asked again twice, a few seconds apart, then left.
      var tries = whole(img.getAttribute("data-tries")) + 1;
      if (tries > 2) return false;
      img.setAttribute("data-tries", String(tries));
      setTimeout(function () { img.src = original + "?try=" + tries; }, 1500 * tries);
      return true;
    }
    if (picture) {
      picture.addEventListener("error", function () { fallBack(picture); });
      if (picture.complete && picture.naturalWidth === 0 && picture.getAttribute("src")) fallBack(picture);
    }
    // A click on the picture itself is its magnifying glass (S-3620); the button stays, for the keyboard.
    function byPicture() {
      var shown = figure.querySelector(".zoom-picture");
      if (!shown || !stage) return;
      stage.classList.add("opens");
      shown.addEventListener("click", function (event) {
        if (opener.hidden || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        opener.click();
      });
    }
    // Drawn with a recipe (S-437b4): no tiles to zoom, but larger all the same.
    if (MODAL && opener && figure.getAttribute("data-drawn") && figure.querySelector(".zoom-picture")) {
      opener.hidden = false;
      opener.addEventListener("click", function () { showLarger(figure); });
      byPicture();
      return;
    }
    // One of the site's own pictures on a page (S-2430) has no tiles: itself, as large as it is.
    var alone = !service && figure.getAttribute("data-direct") && W && H;
    if (!alone && (!SERVICE.test(service) || !W || !H || !T || factors.length === 0)) return;
    if (!picture || !stage || !opener) return;
    opener.hidden = false;
    byPicture();

    var view = null, turner = null, under = null, layer = null, tools = null, status = null;
    var zoomIn = null, zoomOut = null, fitButton = null, closeButton = null, percent = null;
    var ready = false, failed = false, showing = false, entire = true;
    var scale = 0, x = 0, y = 0, tiles = {};
    // The plain picture stays and zoom is given up, with the reason (S-429).
    function abort(reason) {
      failed = true;
      ready = false;
      showing = false;
      stage.classList.remove("zooming");
      if (view && view.parentNode) view.parentNode.removeChild(view);
      opener.hidden = true;
      stage.classList.remove("opens");
      if (MODAL && wanted === figure && overlay && overlay.dialog.open) {
        // Reached by Next: the plain picture instead. Nothing to show at all: closed.
        if (reason === "view-has-no-size") overlay.dialog.close();
        else presentPlain(figure);
      }
      stage.setAttribute("data-zoom-failed", reason);
      try { console.warn("[zoom] not available (" + reason + "): " + service); } catch (e) {}
    }
    function leave(focus) {
      if (MODAL) {
        if (overlay && overlay.dialog.open) overlay.dialog.close();
        return;
      }
      showing = false;
      stage.classList.remove("zooming");
      if (focus) opener.focus();
    }
    function enter() {
      if (MODAL) {
        if (wanted !== figure) return;
        present(figure, view);
      } else stage.classList.add("zooming");
      showing = true;
      var r = view.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) { abort("view-has-no-size"); return; }
      scale = fit();
      draw();
      if (!telling()) view.focus();
    }
    function open() {
      if (failed) return;
      if (view) { if (ready) enter(); return; }
      build();
    }
    opener.addEventListener("click", function () {
      wanted = figure;
      if (failed && MODAL) presentPlain(figure);
      else open();
    });
    figure.addEventListener("zoomhide", function () {
      if (!MODAL) leave(false);
      // Flipped away on the page before its larger picture came: it isn't wanted now.
      else if (wanted === figure && !(overlay && overlay.dialog.open)) wanted = null;
    });
    viewers.push({
      figures: [figure],
      open: open,
      failed: function () { return failed; },
      // Seen whole it stays whole; zoomed in, it turns about what is in the middle.
      turn: function (change) {
        change();
        if (!ready || !showing) return;
        if (entire) scale = fit();
        draw();
      }
    });

    function build() {
      view = document.createElement("div");
      view.className = "zoom-view";
      view.tabIndex = 0;
      view.setAttribute("role", "group");
      view.setAttribute("aria-roledescription", "zoomable image");
      view.setAttribute("aria-label", word(figure, "help", "{title}").replace("{title}", picture.alt || "Image"));
      under = document.createElement("img");
      under.className = "zoom-under";
      under.alt = "";
      under.draggable = false;
      // Only a picture that has really loaded takes the plain one's place.
      under.addEventListener("load", function () {
        if (failed || ready) return;
        ready = true;
        enter();
      });
      under.addEventListener("error", function () {
        if (!ready && !fallBack(under)) abort("picture-failed");
      });
      layer = document.createElement("div");
      layer.className = "zoom-layer";
      turner = document.createElement("div");
      turner.className = "zoom-turn";
      turner.appendChild(under);
      turner.appendChild(layer);
      view.appendChild(turner);

      tools = document.createElement("div");
      tools.className = "zoom-tools";
      function button(path, name, fallback) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "pic-btn";
        b.setAttribute("aria-label", word(figure, name, fallback));
        b.appendChild(icon(path));
        tools.appendChild(b);
        return b;
      }
      if (MODAL) {
        zoomOut = button(ICONS.minus, "zoom-out", "Zoom out");
        percent = element("span", "zoom-percent");
        percent.setAttribute("aria-hidden", "true");
        tools.appendChild(percent);
      }
      zoomIn = button(ICONS.plus, "zoom-in", "Zoom in");
      if (!zoomOut) zoomOut = button(ICONS.minus, "zoom-out", "Zoom out");
      fitButton = button(ICONS.fit, "zoom-fit", "Fit the whole image");
      // The overlay's own look has no room for it: 0 fits the picture, and so does zooming out.
      fitButton.hidden = MODAL;
      // The overlay has a Close button of its own.
      if (!MODAL) closeButton = button(ICONS.close, "zoom-close", "Close the zoom view");
      status = document.createElement("span");
      status.className = "visually-hidden zoom-status";
      status.setAttribute("aria-live", "polite");
      tools.appendChild(status);
      view.appendChild(tools);
      wire();
      if (!MODAL) stage.appendChild(view);
      under.src = picture.getAttribute("src");
    }
    function box() {
      var r = view.getBoundingClientRect();
      return { w: Math.max(1, r.width), h: Math.max(1, r.height), left: r.left, top: r.top };
    }
    // Seen whole in the overlay, a picture stands clear of the zoom buttons under it.
    var UNDER = MODAL ? 72 : 0;
    function fit() {
      var b = box(), r = reach(lookOf(figure), W, H);
      return Math.min(b.w / r.w, Math.max(b.h / 2, b.h - UNDER) / r.h);
    }
    function most() {
      return Math.max(fit(), MAX_SCALE);
    }
    // The photo turned (S-2790) is still drawn upright, in a layer turned about
    // the middle of the view: what is seen is worked out from that middle.
    function clamp() {
      var b = box(), vw = b.w / scale, vh = b.h / scale, v = lookOf(figure), r = reach(v, W, H);
      var cx = x + vw / 2 - W / 2, cy = y + vh / 2 - H / 2;
      var px = v[0] * cx + v[2] * cy, py = v[1] * cx + v[3] * cy, mx = Math.max(0, (r.w - vw) / 2), my = (r.h - vh) / 2;
      px = Math.max(-mx, Math.min(mx, px));
      py = my <= 0 ? Math.min(-2 * my, UNDER / scale) / 2 : Math.max(-my, Math.min(my, py));
      x = v[0] * px + v[1] * py + W / 2 - vw / 2;
      y = v[2] * px + v[3] * py + H / 2 - vh / 2;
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
      entire = scale <= fit() * 1.001;
      var b = box();
      place(under, -x * scale, -y * scale, W * scale, H * scale);
      var v = lookOf(figure), vw = b.w / scale, vh = b.h / scale;
      turner.style.transform = matrixOf(v, 1);
      // The upright part of the photo that holds all that is seen.
      var hx = (Math.abs(v[0]) * vw + Math.abs(v[1]) * vh) / 2, hy = (Math.abs(v[2]) * vw + Math.abs(v[3]) * vh) / 2;
      var midX = x + vw / 2, midY = y + vh / 2;
      // Tiles only once the picture underneath is no longer sharp enough:
      // never at the whole-image view, never once it is the original file.
      var onScreen = W * scale * (window.devicePixelRatio || 1);
      // The original file underneath (a direct picture, S-185, or a fallback) is as sharp as it gets.
      var sharp =
        under.getAttribute("data-fell-back") || figure.getAttribute("data-direct")
          ? W
          : whole(picture.getAttribute("width"));
      var noTiles = alone || tilesOff || onScreen <= sharp * 1.05;
      var f = alone ? 1 : factorFor(), R = (T || W) * f, wanted = {}, count = 0, fresh = [];
      var i0 = Math.max(0, Math.floor((midX - hx) / R)), i1 = Math.min(Math.ceil(W / R) - 1, Math.floor((midX + hx) / R));
      var j0 = Math.max(0, Math.floor((midY - hy) / R)), j1 = Math.min(Math.ceil(H / R) - 1, Math.floor((midY + hy) / R));
      // None asked for (the cleanup below removes any shown): see noTiles.
      if (noTiles) j1 = j0 - 1;
      for (var j = j0; j <= j1; j++) {
        for (var i = i0; i <= i1 && count < MAX_TILES; i++) {
          var rx = i * R, ry = j * R, rw = Math.min(R, W - rx), rh = Math.min(R, H - ry);
          var url = service + "/" + rx + "," + ry + "," + rw + "," + rh + "/" + Math.ceil(rw / f) + ",/0/default.jpg";
          var tile = tiles[url];
          if (!tile) {
            tile = tiles[url] = newTile(url);
            tile.far = Math.abs(rx + rw / 2 - midX) + Math.abs(ry + rh / 2 - midY);
            fresh.push(tile);
          }
          if (tile.parentNode !== layer) layer.appendChild(tile);
          place(tile, (rx - x) * scale, (ry - y) * scale, rw * scale, rh * scale);
          wanted[url] = true;
          count++;
        }
      }
      for (var key in tiles) {
        if (!wanted[key]) {
          dropTile(tiles[key]);
          delete tiles[key];
        }
      }
      fresh.sort(function (a, b) { return a.far - b.far; });
      line = fresh.concat(line);
      askTiles();
      var shown = Math.round((scale / fit()) * 100);
      status.textContent = word(figure, "zoomed", "Zoomed to {percent}%").replace("{percent}", String(shown));
      if (percent) percent.textContent = shown + "%";
      zoomOut.disabled = scale <= fit();
      fitButton.disabled = scale <= fit();
      zoomIn.disabled = scale >= most();
      if (scale > fit()) view.classList.add("zoomed");
      else view.classList.remove("zoomed");
    }
    function zoomAt(k, cx, cy) {
      var b = box();
      if (cx === undefined) { cx = b.w / 2; cy = b.h / 2; }
      var v = lookOf(figure), dx = cx - b.w / 2, dy = cy - b.h / 2;
      // Where on the upright photo that is, from the middle of the view.
      cx = b.w / 2 + v[0] * dx + v[1] * dy;
      cy = b.h / 2 + v[2] * dx + v[3] * dy;
      var ix = x + cx / scale, iy = y + cy / scale;
      scale = Math.max(fit(), Math.min(most(), scale * k));
      x = ix - cx / scale;
      y = iy - cy / scale;
      draw();
    }
    function pan(dx, dy) {
      var v = lookOf(figure);
      x -= (v[0] * dx + v[1] * dy) / scale;
      y -= (v[2] * dx + v[3] * dy) / scale;
      draw();
    }
    // Seen whole in the overlay: left and right, or a swipe, go to the next one.
    function turns() { return MODAL && storyOf(figure).thumbs.length > 1 && scale <= fit(); }
    function wire() {
    zoomIn.addEventListener("click", function () { zoomAt(2); });
    zoomOut.addEventListener("click", function () { zoomAt(0.5); });
    fitButton.addEventListener("click", function () { scale = fit(); draw(); });
    if (closeButton) closeButton.addEventListener("click", function () { leave(true); });
    view.addEventListener("keydown", function (event) {
      var b = box(), step = 0.2;
      if (turns() && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        move(storyOf(figure).at() + (event.key === "ArrowLeft" ? -1 : 1));
        return;
      }
      switch (event.key) {
        case "+": case "=": zoomAt(2); break;
        case "-": case "_": zoomAt(0.5); break;
        case "0": scale = fit(); draw(); break;
        case "Escape": leave(true); break;
        case "ArrowLeft": pan(b.w * step, 0); break;
        case "ArrowRight": pan(-b.w * step, 0); break;
        case "ArrowUp": pan(0, b.h * step); break;
        case "ArrowDown": pan(0, -b.h * step); break;
        default: return;
      }
      event.preventDefault();
    });
    var pointers = {}, held = 0, spread = 0, from = null;
    function points() {
      var list = [];
      for (var id in pointers) list.push(pointers[id]);
      return list;
    }
    function apart(list) {
      return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
    }
    // The buttons on the view are the buttons': a press on one is not a drag.
    function onTools(event) {
      return !!(event.target && event.target.closest && event.target.closest(".zoom-tools"));
    }
    view.addEventListener("pointerdown", function (event) {
      if (onTools(event)) return;
      if (event.button !== undefined && event.button > 0) return;
      if (view.setPointerCapture) view.setPointerCapture(event.pointerId);
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      held++;
      from = held === 1 && turns() ? { x: event.clientX, y: event.clientY } : null;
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
    view.addEventListener("pointerup", function (event) {
      var start = from;
      from = null;
      release(event);
      if (!start || !turns()) return;
      var dx = event.clientX - start.x;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(event.clientY - start.y)) move(storyOf(figure).at() + (dx < 0 ? 1 : -1));
    });
    view.addEventListener("pointercancel", release);
    view.addEventListener("dblclick", function (event) {
      if (onTools(event)) return;
      var b = box();
      zoomAt(2, event.clientX - b.left, event.clientY - b.top);
    });
    view.addEventListener("wheel", function (event) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      var b = box();
      zoomAt(event.deltaY < 0 ? 1.25 : 0.8, event.clientX - b.left, event.clientY - b.top);
    }, { passive: false });
    window.addEventListener("resize", function () { 
      if (!ready || !showing || !view.parentNode) return;
      // Seen whole, it stays whole in a window of another size (a phone turned on its side).
      if (entire) scale = fit();
      draw();
    });
    }
  }
  var figures = document.querySelectorAll("figure.zoom[data-zoom], figure.zoom[data-drawn]");
  for (var n = 0; n < figures.length; n++) viewer(figures[n]);
  // A picture an exhibit's page adds when it is asked for (S-2430).
  document.addEventListener("zoomadd", function (event) {
    if (event.target && event.target.matches && event.target.matches("figure.zoom")) viewer(event.target);
  });
  // Several pictures: one at a time, flipped through (John, 2026-12-07).
  var galleries = document.querySelectorAll(".item-images[data-gallery]");
  for (var g = 0; g < galleries.length; g++) (function (gallery) {
    var figs = gallery.querySelectorAll("figure.zoom");
    var pager = gallery.querySelector(".gallery-pager");
    if (figs.length < 2 || !pager) return;
    var status = pager.querySelector(".gallery-status");
    var picks = pager.querySelectorAll("button[data-show]");
    var template = gallery.getAttribute("data-w-status") || "Image {n} of {total}";
    var current = 0;
    function show(i) {
      var before = current;
      current = (i + figs.length) % figs.length;
      for (var k = 0; k < figs.length; k++) {
        if (k !== current && !figs[k].hidden) figs[k].dispatchEvent(new Event("zoomhide"));
        figs[k].hidden = k !== current;
      }
      for (var p = 0; p < picks.length; p++) picks[p].setAttribute("aria-current", p === current ? "true" : "false");
      if (status) status.textContent = template.replace("{n}", String(current + 1)).replace("{total}", String(figs.length));
      return before;
    }
    // Previous and Next are links on each picture (to the neighbouring
    // picture, which is all they do without this script); here they flip.
    var steps = gallery.querySelectorAll("a[data-step]");
    for (var s = 0; s < steps.length; s++) steps[s].addEventListener("click", function (event) {
      event.preventDefault();
      var direction = this.getAttribute("data-step") === "-1" ? -1 : 1;
      show(current + direction);
      // The picture the link was on is hidden now: keep the keyboard on the same control.
      var same = figs[current].querySelector('a[data-step="' + direction + '"]');
      if (same && same.focus) same.focus();
    });
    for (var q = 0; q < picks.length; q++) picks[q].addEventListener("click", function () {
      show(whole(String(Number(this.getAttribute("data-show")) + 1)) - 1);
    });
    // A small picture the image service can't make: the original instead.
    var smalls = pager.querySelectorAll("img[data-original]");
    function original() {
      var o = this.getAttribute("data-original") || "";
      try {
        var u = new URL(o, location.href);
        if (u.origin === location.origin && FILE.test(u.pathname) && this.getAttribute("src") !== u.pathname) this.src = u.pathname;
      } catch (e) {}
    }
    for (var t = 0; t < smalls.length; t++) smalls[t].addEventListener("error", original);
    flips.push({
      figures: Array.prototype.slice.call(figs),
      pick: function (n) { show(n); return figs[current]; },
      thumbs: function () {
        return Array.prototype.map.call(picks, function (b, n) {
          var copy = copyOf(b.firstElementChild, "-story-" + n);
          if (copy.tagName === "IMG") copy.addEventListener("error", original);
          return copy;
        });
      },
      shown: function () { return figs[current]; }
    });
    pager.hidden = false;
    show(0);
  })(galleries[g]);
})();
`;

/**
 * "Who's in this photo" on the public item page (T-195b, D-471): served as
 * it is (`scriptAsset`) from the site's own host at `/site/tags.js`, loaded
 * only by an item page that lists public tags (`script-src 'self'`).
 *
 * Pointing at, focusing or tapping a name in the list outlines that
 * person's box on the picture: an empty box placed over the picture's
 * `.zoom-stage` through the CSS object model (the page policy allows no
 * inline style markup), in fractions of the picture, so it fits any size
 * the picture is shown at. In a gallery that shows one picture at a time,
 * tapping a name shows its picture first. Leaving the name takes the box
 * away. It reads only data attributes it checks (a file ID, four fractions)
 * and sends no request. Without it the list still shows every name, linked
 * to the person's page when there is one: nothing needs the script.
 *
 * The places a visitor's words were found on the pictures (T-157c,
 * `.word-hits`) work the same way, and the first is outlined as the page
 * opens (its picture shown first in a gallery).
 */
export const TAGS_SCRIPT = `"use strict";
(function () {
  var ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var FRACTION = /^(?:0|1|0?\\.[0-9]{1,6})$/;
  var shown = null;
  function boxOf(item) {
    var parts = (item.getAttribute("data-box") || "").split(",");
    if (parts.length !== 4) return null;
    for (var i = 0; i < 4; i++) if (!FRACTION.test(parts[i])) return null;
    return parts.map(Number);
  }
  function figureOf(item) {
    var file = item.getAttribute("data-file") || "";
    if (!ID.test(file)) return null;
    var figures = document.querySelectorAll("figure.zoom[data-original]");
    for (var i = 0; i < figures.length; i++) {
      var original = figures[i].getAttribute("data-original") || "";
      if (original.slice(-(file.length + 7)) === "/files/" + file) return figures[i];
    }
    return null;
  }
  function hide() {
    if (shown && shown.parentNode) shown.parentNode.removeChild(shown);
    shown = null;
  }
  function outline(item, reveal) {
    hide();
    var box = boxOf(item);
    var figure = figureOf(item);
    if (!box || !figure) return;
    if (reveal && figure.offsetParent === null && /^item-image-[0-9]+$/.test(figure.id)) {
      var n = Number(figure.id.slice(11)) - 1;
      var thumb = document.querySelector('.gallery-thumbs button[data-show="' + n + '"]');
      if (thumb) thumb.click();
    }
    var stage = figure.querySelector(".zoom-stage");
    if (!stage || stage.classList.contains("zooming")) return;
    var mark = document.createElement("span");
    mark.className = "tag-outline";
    mark.setAttribute("aria-hidden", "true");
    mark.style.left = box[0] * 100 + "%";
    mark.style.top = box[1] * 100 + "%";
    mark.style.width = box[2] * 100 + "%";
    mark.style.height = box[3] * 100 + "%";
    stage.appendChild(mark);
    shown = mark;
  }
  var items = document.querySelectorAll(".photo-tags li[data-file], .word-hits li[data-file]");
  for (var i = 0; i < items.length; i++) {
    (function (item) {
      item.addEventListener("mouseenter", function () { outline(item, false); });
      item.addEventListener("mouseleave", hide);
      item.addEventListener("focusin", function () { outline(item, true); });
      item.addEventListener("focusout", hide);
      item.addEventListener("click", function () { outline(item, true); });
    })(items[i]);
  }
  // Words looked for (T-157c): the first place found is shown at once, once
  // the page's other scripts (the gallery) have run.
  function showFirst() {
    // The first place on a picture this page shows (the book view shows a spread).
    var found = document.querySelectorAll(".word-hits li[data-file]");
    for (var k = 0; k < found.length; k++) {
      if (figureOf(found[k])) {
        outline(found[k], true);
        return;
      }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showFirst);
  else showFirst();
})();
`;

/**
 * An exhibit's pages (S-2430, S-2440; John, 2026-12-27), `/site/exhibit.js`,
 * loaded only by them:
 *
 * - Its photos open full screen, in the item page's own viewer
 *   (`/site/zoom.js`, asked for the first time one is opened), from a button
 *   on each and by pressing the photo itself.
 * - A link to a record shows a small card first: its picture, name and first
 *   words. Pointing at the link or reaching it with the keyboard shows it;
 *   moving off both, or Escape, closes it. On a touch screen the first tap
 *   shows it and its Open button, or a second tap, opens the page. The page
 *   opens in a new tab, so the exhibit stays where it was, and the link says so.
 *
 * Both read the record's own public page, as any visitor is given it (a
 * saved copy where there is one), so they can show nothing that page
 * doesn't; asked for as a prefetch, it counts as no visit. Only words and
 * picture addresses of this host are taken from it. Its words come from the
 * script tag (`data-w-*`). Without it the photos show and the links open.
 */
export const EXHIBIT_SCRIPT = `"use strict";
(function () {
  var me = document.currentScript;
  var main = document.querySelector("main");
  if (!me || !main || !window.fetch || !window.DOMParser) return;
  var RECORD = /^((?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?)\\/records\\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
  var PHOTO = /^((?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?)\\/site\\/images\\/([0-9a-f-]{36})\\/([0-9a-f-]{36})$/;
  var FILE = /^((?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?)\\/records\\/([0-9a-f-]{36})\\/files\\/([0-9a-f-]{36})$/;
  function word(name) { return me.getAttribute("data-w-" + name) || ""; }
  function here(address) {
    try {
      var u = new URL(address, location.href);
      return u.origin === location.origin ? u : null;
    } catch (e) { return null; }
  }
  function make(tag, name, text) {
    var e = document.createElement(tag);
    if (name) e.className = name;
    if (text) e.textContent = text;
    return e;
  }
  // A record's own public page, read once.
  var pages = {};
  function pageOf(path) {
    if (!pages[path]) {
      pages[path] = fetch(path, { credentials: "same-origin", headers: { Accept: "text/html", Purpose: "prefetch" } })
        .then(function (answer) {
          if (!answer.ok) throw new Error(String(answer.status));
          return answer.text();
        })
        .then(function (text) { return new DOMParser().parseFromString(text, "text/html"); });
      // Not kept when it failed: a busy server may answer next time.
      pages[path].catch(function () { delete pages[path]; });
    }
    return pages[path];
  }

  // --- Photos, full screen -------------------------------------------------
  var MODAL = typeof HTMLDialogElement === "function" && typeof HTMLDialogElement.prototype.showModal === "function";
  var zoomed = null, asked = null;
  function zoomScript() {
    if (!zoomed) zoomed = new Promise(function (done, failed) {
      var s = document.createElement("script");
      s.src = word("zoom-script");
      s.onload = done;
      s.onerror = function () { zoomed = null; failed(new Error("zoom.js")); };
      document.head.appendChild(s);
    });
    return zoomed;
  }
  // Where the viewers this page adds stand, never seen: each opens in its own overlay.
  var stand = null;
  function added(figure) {
    if (!stand) {
      stand = make("section", "item-images");
      stand.hidden = true;
      for (var i = 0; i < me.attributes.length; i++) {
        var a = me.attributes[i];
        if (a.name.indexOf("data-w-") === 0) stand.setAttribute(a.name, a.value);
      }
      document.body.appendChild(stand);
    }
    figure.removeAttribute("id");
    stand.appendChild(figure);
    var picture = figure.querySelector("img");
    if (picture) picture.removeAttribute("loading");
    figure.dispatchEvent(new CustomEvent("zoomadd", { bubbles: true }));
    return figure;
  }
  // One picture by itself: one of the site's own, or a record's whose page can't be read now.
  function alone(img) {
    var figure = make("figure", "zoom");
    figure.setAttribute("data-direct", "1");
    figure.setAttribute("data-width", String(img.naturalWidth));
    figure.setAttribute("data-height", String(img.naturalHeight));
    var stage = make("div", "zoom-stage");
    var copy = make("img", "zoom-picture");
    copy.src = img.currentSrc || img.src;
    copy.alt = img.alt;
    stage.appendChild(copy);
    figure.appendChild(stage);
    var opener = make("button");
    opener.type = "button";
    opener.hidden = true;
    opener.setAttribute("data-zoom-open", "");
    figure.appendChild(opener);
    return figure;
  }
  function figureOf(img) {
    var at = here(img.currentSrc || img.src);
    var photo = at && PHOTO.exec(at.pathname);
    if (!photo) return Promise.resolve(alone(img));
    return pageOf(photo[1] + "/records/" + photo[2]).then(function (page) {
      var all = page.querySelectorAll("figure.zoom[data-original]");
      for (var i = 0; i < all.length; i++) {
        var file = here(all[i].getAttribute("data-original"));
        if (file && file.pathname.indexOf(photo[3]) !== -1) {
          var figure = document.importNode(all[i], true);
          var picture = figure.querySelector("img.zoom-picture");
          if (picture) picture.alt = img.alt || picture.alt;
          return figure;
        }
      }
      return alone(img);
    }, function () { return alone(img); });
  }
  // What stands beside a photo when it is open (S-2740): its caption or its
  // record's title, its record's words, its source, and the page's other photos.
  var photos = [], at = 0, turn = 0;
  function thumbs() { return photos.map(function (p) { return p.img.currentSrc || p.img.src; }); }
  function clip(text, most) {
    text = (text || "").replace(/\\s+/g, " ").trim();
    return text.length > most ? text.slice(0, most - 3).replace(/\\s+\\S*$/, "") + "\\u2026" : text;
  }
  function storyOf(one, n) {
    var img = one.img, alt = (img.alt || "").trim();
    var story = { title: one.caption || alt, text: "", by: one.by, link: one.link, thumbs: thumbs(), at: function () { return n; }, go: go };
    var from = here(img.currentSrc || img.src);
    var photo = from && PHOTO.exec(from.pathname);
    function plain() {
      if (!story.text && alt !== story.title) story.text = alt;
      return story;
    }
    if (!photo) return Promise.resolve(plain());
    var path = photo[1] + "/records/" + photo[2];
    return pageOf(path).then(function (page) {
      var name = page.querySelector("main h1");
      var said = page.querySelector(".item-description, .item-story p");
      if (!one.caption && name) story.title = name.textContent.trim();
      if (said) story.text = clip(said.textContent, 600);
      if (!story.link) story.link = { href: path, text: word("see-record") };
      return plain();
    }, plain);
  }
  // A photo further down the page may not have loaded yet.
  function loaded(img) {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise(function (done) {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      img.loading = "eager";
      if (img.complete) done();
    });
  }
  function busy(on) {
    var stage = document.querySelector("dialog.zoom-overlay[open] .overlay-stage");
    if (stage && on) stage.setAttribute("aria-busy", "true");
    else if (stage) stage.removeAttribute("aria-busy");
  }
  function open(n) {
    var one = photos[n], mine = ++turn;
    asked = one.button;
    one.button.setAttribute("aria-busy", "true");
    busy(true);
    if (!one.ready) one.ready = loaded(one.img).then(function () {
      return Promise.all([figureOf(one.img), storyOf(one, n), zoomScript()]);
    }).then(function (all) {
      all[0].story = all[1];
      return added(all[0]);
    });
    one.ready.then(function (figure) {
      // Another was asked for while this one loaded.
      if (mine !== turn) return;
      at = n;
      var opener = figure.querySelector("[data-zoom-open]");
      if (opener) opener.click();
    }, function () {
      one.ready = null;
      if (mine === turn) busy(false);
    }).then(function () { one.button.removeAttribute("aria-busy"); });
    // Asked again if nothing opened.
    setTimeout(function () {
      if (mine !== turn) return;
      if (!document.querySelector("dialog.zoom-overlay[open]")) asked = null;
      else busy(false);
    }, 4000);
  }
  function go(n) { if (n !== at) open(n); }
  // Closed: the keyboard goes back to the photo last shown.
  document.addEventListener("close", function () {
    var back = asked;
    asked = null;
    turn++;
    // One card at a time (/site/cards.js): the card with that photo shows first.
    if (back) back.dispatchEvent(new CustomEvent("photoback", { bubbles: true }));
    if (back) setTimeout(function () { back.focus(); }, 0);
  }, true);
  // The line under a photo that leads to its record, or says where else it is from: its source.
  function sourceOf(img) {
    var figure = img.closest("figure"), said = figure && figure.querySelector("figcaption .bpb-source");
    if (said) {
      var from = said.querySelector("a");
      return { href: from ? from.href : "", text: (from ? from.firstChild : said).textContent.trim() };
    }
    var widget = img.closest(".bpb-widget"), next = widget && widget.nextElementSibling;
    var link = next && next.querySelector(".bpb-text > p:only-child > a:only-child");
    var to = link && here(link.href);
    return to && RECORD.test(to.pathname) ? { href: link.href, text: link.textContent.trim() } : null;
  }
  function captionOf(caption) {
    if (!caption) return "";
    var own = caption.querySelector(".bpb-caption");
    if (own || caption.querySelector(".bpb-source")) return own ? own.textContent.trim() : "";
    return (caption.firstElementChild || caption).textContent.trim();
  }
  // Who made it and when, for a picture from outside the catalog (S-2760).
  function byOf(caption) {
    var said = caption && caption.querySelector(".bpb-source[data-by]");
    return said ? said.getAttribute("data-by") : "";
  }
  if (MODAL) [].forEach.call(main.querySelectorAll(".page-image img, .page-feature img, .bpb-image img"), function (img) {
    var link = img.closest("a");
    var to = link && here(link.href);
    // A picture that leads somewhere of its own keeps that.
    if (link && !(to && RECORD.test(to.pathname))) return;
    var said = img.closest("figure"), caption = said && said.querySelector("figcaption");
    var holder = make("span", "photo-larger");
    (link || img).parentNode.insertBefore(holder, link || img);
    holder.appendChild(link || img);
    var button = make("button", "photo-larger-button");
    button.type = "button";
    button.setAttribute("aria-label", (word("open-larger") || "{title}").replace("{title}", img.alt || ""));
    holder.appendChild(button);
    var n = photos.push({
      img: img,
      button: button,
      caption: captionOf(caption),
      by: byOf(caption),
      link: sourceOf(img)
    }) - 1;
    button.addEventListener("click", function () { if (!asked) open(n); });
    img.addEventListener("click", function (event) {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (!asked) open(n);
    });
  });

  // --- Links to records, with a card first ----------------------------------
  var card = null, shownFor = null, timer = 0, since = 0;
  function close() {
    clearTimeout(timer);
    if (shownFor) shownFor.removeAttribute("aria-describedby");
    shownFor = null;
    if (card) card.hidden = true;
  }
  function soon(work, wait) {
    clearTimeout(timer);
    timer = setTimeout(work, wait);
  }
  function build() {
    card = make("div", "link-card");
    card.hidden = true;
    card.addEventListener("pointerenter", function () { clearTimeout(timer); });
    card.addEventListener("pointerleave", function (event) { if (event.pointerType === "mouse") soon(close, 250); });
    main.appendChild(card);
  }
  function place(link) {
    // Beside the first line of the link, inside the window; the stylesheet puts it at the foot of a narrow one.
    var r = link.getClientRects()[0] || link.getBoundingClientRect();
    var w = card.offsetWidth, h = card.offsetHeight, gap = 8;
    var left = Math.max(gap, Math.min(r.left, document.documentElement.clientWidth - w - gap));
    var under = r.bottom + gap + h <= window.innerHeight || r.top < h + gap;
    card.style.left = left + "px";
    card.style.top = Math.max(gap, under ? Math.min(r.bottom + gap, window.innerHeight - h - gap) : r.top - gap - h) + "px";
  }
  function fill(link, page) {
    while (card.firstChild) card.removeChild(card.firstChild);
    var words = make("div", "link-card-words");
    if (page) {
      var original = page.querySelector("figure.zoom[data-original]");
      var file = original && here(original.getAttribute("data-original"));
      var its = file && FILE.exec(file.pathname);
      if (its) {
        var img = make("img");
        img.alt = "";
        img.addEventListener("error", function () { img.remove(); });
        img.addEventListener("load", function () { if (shownFor === link) place(link); });
        img.src = its[1] + "/site/images/" + its[2] + "/" + its[3] + "?size=card";
        card.appendChild(img);
      }
      var kind = page.querySelector(".item-kind");
      if (kind) words.appendChild(make("p", "link-card-kind", kind.textContent.trim()));
      var name = page.querySelector("main h1");
      words.appendChild(make("p", "link-card-name", (name ? name.textContent : link.textContent).trim()));
      var said = page.querySelector(".item-description, .item-story p") || page.querySelector('meta[name="description"]');
      var text = said ? (said.getAttribute("content") || said.textContent || "").replace(/\\s+/g, " ").trim() : "";
      if (text.length > 160) text = text.slice(0, 157).replace(/\\s+\\S*$/, "") + "\\u2026";
      if (text) words.appendChild(make("p", "link-card-text", text));
    } else {
      words.appendChild(make("p", "link-card-name", link.textContent.trim()));
      words.appendChild(make("p", "link-card-text", word("loading")));
    }
    words.id = "link-card-words";
    card.appendChild(words);
    var row = make("div", "link-card-row");
    // The link itself does the same from the keyboard.
    var open = make("a", "link-card-open", word("open"));
    open.href = link.href;
    open.target = "_blank";
    open.rel = "noopener";
    open.tabIndex = -1;
    open.addEventListener("click", close);
    var shut = make("button", "link-card-close", word("close"));
    shut.type = "button";
    shut.tabIndex = -1;
    shut.addEventListener("click", close);
    row.appendChild(open);
    row.appendChild(shut);
    card.appendChild(row);
  }
  function show(link) {
    clearTimeout(timer);
    if (shownFor === link) return;
    close();
    if (!card) build();
    shownFor = link;
    since = Date.now();
    fill(link, null);
    card.hidden = false;
    place(link);
    pageOf(here(link.href).pathname).then(function (page) {
      if (shownFor !== link) return;
      fill(link, page);
      place(link);
      link.setAttribute("aria-describedby", "link-card-words");
    }, function () { if (shownFor === link) close(); });
  }
  [].forEach.call(main.querySelectorAll("a[href]"), function (link) {
    var to = here(link.href);
    if (!to || !RECORD.test(to.pathname) || link.closest("nav, .xcards, .xcards-grid")) return;
    link.target = "_blank";
    link.rel = "noopener";
    link.appendChild(make("span", "visually-hidden", " " + word("new-tab")));
    // A picture opens larger instead; its link is for the keyboard.
    if (link.querySelector("img")) return;
    link.classList.add("has-card");
    var touched = false;
    link.addEventListener("pointerdown", function (event) { touched = event.pointerType === "touch" || event.pointerType === "pen"; });
    link.addEventListener("pointerenter", function (event) {
      if (event.pointerType === "mouse") soon(function () { show(link); }, 250);
    });
    link.addEventListener("pointerleave", function (event) {
      if (event.pointerType === "mouse") soon(close, 250);
    });
    link.addEventListener("focus", function () { if (!touched) show(link); });
    link.addEventListener("blur", function () { if (!touched) soon(close, 100); });
    link.addEventListener("click", function (event) {
      if (touched && shownFor !== link) {
        event.preventDefault();
        show(link);
      } else close();
      touched = false;
    });
  });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") close(); });
  document.addEventListener("pointerdown", function (event) {
    if (shownFor && card && !card.contains(event.target) && !shownFor.contains(event.target)) close();
  });
  // A card stays beside its link only while the page stands still.
  window.addEventListener("scroll", function () {
    // Not for the scroll that brought the link into view.
    if (shownFor && Date.now() - since > 400) close();
  }, { passive: true });
})();
`;
