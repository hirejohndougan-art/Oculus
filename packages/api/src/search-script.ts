/**
 * The advanced search's script (S-196), `/site/search.js`, loaded only by a
 * page with an advanced search panel. It adds to what works without it:
 *
 * - The subject box suggests the site's subjects as the visitor types, from
 *   `/search/choices` (a native `<datalist>`, so the browser draws the list
 *   and keyboard use is the browser's own).
 * - A type or decade list the page left empty (the home page doesn't read
 *   them, to stay light on shared hosting) is filled when the panel opens.
 *
 * - The "?" help notes (S-203) open one at a time: opening one closes the
 *   others, and Escape closes the open one and returns focus to its "?".
 * - Each citation's Copy button (S-204, S-625) appears only with the script,
 *   and copies the citation's text, with its italics for a word processor
 *   where the browser can. The day it was read is set to the visitor's own.
 * - The item page's folds (T-204j) keep the address in step: opening one
 *   puts its own address in the address bar (`replaceState`), shutting it
 *   takes it out, so a shared link opens the same part. "Cite this" opens the
 *   citations in place and moves there. A click with a modifier key (new tab
 *   or window) is left to the browser.
 *
 * Only its own origin is asked (`connect-src 'self'`); answers are kept per
 * page, so typing back and forth asks once per word. Without the script the
 * panel still searches: a typed subject is matched by the server.
 */
export const SEARCH_SCRIPT = `"use strict";
(function () {
  var CHOICES = /^(?:\\/[a-z0-9]+(?:-[a-z0-9]+)*)?\\/search\\/choices$/;
  var FACETS = { types: 1, subjects: 1, decades: 1 };
  function wire(panel) {
    var form = panel.querySelector("form[data-choices]");
    if (!form) return;
    var base = form.getAttribute("data-choices") || "";
    if (!CHOICES.test(base)) return;
    var cache = {};
    function get(facet, typed, done, missed) {
      if (!FACETS[facet]) return;
      var key = facet + "\\n" + typed;
      if (cache[key]) { done(cache[key]); return; }
      var x = new XMLHttpRequest();
      x.open("GET", base + "?facet=" + encodeURIComponent(facet) + "&q=" + encodeURIComponent(typed) +
        "&lang=" + encodeURIComponent(document.documentElement.lang || "en"));
      x.setRequestHeader("Accept", "application/json");
      x.onload = function () {
        var answer = null;
        try { if (x.status === 200) answer = JSON.parse(x.responseText); } catch (e) { answer = null; }
        if (!answer || !Array.isArray(answer.choices)) { if (missed) missed(); return; }
        cache[key] = answer.choices;
        done(answer.choices);
      };
      if (missed) x.onerror = missed;
      x.send();
    }
    function fillLists() {
      var lists = form.querySelectorAll("select[data-facet]");
      for (var i = 0; i < lists.length; i++) {
        (function (list) {
          if (list.options.length > 1 || list.getAttribute("data-filled")) return;
          list.setAttribute("data-filled", "1");
          get(list.getAttribute("data-facet"), "", function (choices) {
            for (var j = 0; j < choices.length; j++) {
              var c = choices[j];
              if (!c || typeof c.value !== "string") continue;
              var o = document.createElement("option");
              o.value = c.value;
              o.textContent = typeof c.label === "string" ? c.label : c.value;
              list.appendChild(o);
            }
          // A busy server may answer when the panel is next opened (S-1586).
          }, function () { list.removeAttribute("data-filled"); });
        })(lists[i]);
      }
    }
    if (panel.open) fillLists();
    panel.addEventListener("toggle", function () { if (panel.open) fillLists(); });
    var boxes = form.querySelectorAll("input[data-facet]");
    for (var i = 0; i < boxes.length; i++) {
      (function (box) {
        var list = document.getElementById(box.getAttribute("list") || "");
        if (!list) return;
        var facet = box.getAttribute("data-facet");
        var timer = 0;
        function suggest() {
          var typed = box.value.trim();
          if (typed.length === 1) return;
          get(facet, typed, function (choices) {
            if (box.value.trim() !== typed) return;
            while (list.firstChild) list.removeChild(list.firstChild);
            for (var j = 0; j < choices.length; j++) {
              var c = choices[j];
              if (!c || typeof c.value !== "string") continue;
              var o = document.createElement("option");
              o.value = c.value;
              list.appendChild(o);
            }
          });
        }
        box.addEventListener("input", function () {
          clearTimeout(timer);
          timer = setTimeout(suggest, 250);
        });
        box.addEventListener("focus", function () {
          if (list.options.length === 0) suggest();
        });
      })(boxes[i]);
    }
  }
  var panels = document.querySelectorAll("details.advanced-search,.browse-subject-box");
  for (var i = 0; i < panels.length; i++) wire(panels[i]);
  var helps = document.querySelectorAll("details.help");
  function closeOthers(open) {
    for (var k = 0; k < helps.length; k++) if (helps[k] !== open) helps[k].open = false;
  }
  for (var h = 0; h < helps.length; h++) {
    (function (help) {
      help.addEventListener("toggle", function () { if (help.open) closeOthers(help); });
      help.addEventListener("keydown", function (e) {
        if (e.key !== "Escape" || !help.open) return;
        help.open = false;
        var s = help.querySelector("summary");
        if (s) s.focus();
      });
    })(helps[h]);
  }
  // The server writes its own day; the visitor's may already be another.
  var FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var SHORT = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  var days = document.querySelectorAll("[data-accessed]");
  var today = new Date();
  for (var d = 0; d < days.length; d++) {
    days[d].textContent = days[d].getAttribute("data-accessed") === "apa"
      ? FULL[today.getMonth()] + " " + today.getDate() + ", " + today.getFullYear()
      : today.getDate() + " " + SHORT[today.getMonth()] + " " + today.getFullYear();
  }
  // Plain words for a plain box; the same with its italics (and nothing
  // else of the page's markup) for a word processor.
  function copyCitation(text) {
    var words = (text.textContent || "").replace(/\\s+/g, " ").trim();
    if (typeof ClipboardItem !== "function" || !navigator.clipboard.write) return navigator.clipboard.writeText(words);
    var rich = document.createElement("p");
    for (var c = 0; c < text.childNodes.length; c++) {
      var node = text.childNodes[c];
      var part = node.nodeName === "I" ? document.createElement("i") : null;
      var said = (node.textContent || "").replace(/\\s+/g, " ");
      if (part) part.textContent = said;
      rich.appendChild(part || document.createTextNode(said));
    }
    return navigator.clipboard.write([new ClipboardItem({
      "text/plain": new Blob([words], { type: "text/plain" }),
      "text/html": new Blob([rich.outerHTML], { type: "text/html" })
    })]).catch(function () { return navigator.clipboard.writeText(words); });
  }
  var cites = document.querySelectorAll("[data-copy]");
  for (var m = 0; m < cites.length; m++) {
    (function (box) {
      var text = document.getElementById(box.getAttribute("data-copy") || "");
      if (!text || !navigator.clipboard) return;
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = box.getAttribute("data-w-copy") || "Copy";
      var said = document.createElement("span");
      said.setAttribute("role", "status");
      b.addEventListener("click", function () {
        copyCitation(text).then(function () {
          said.textContent = " " + (box.getAttribute("data-w-copied") || "Copied.");
        }, function () {
          said.textContent = " " + (box.getAttribute("data-w-select") || "Select the text to copy it.");
        });
      });
      box.appendChild(b);
      box.appendChild(said);
    })(cites[m]);
  }
  function keepFold(name) {
    if (!window.history || !history.replaceState || typeof URL !== "function") return;
    var here = new URL(location.href);
    if (name) here.searchParams.set("tab", name);
    else here.searchParams.delete("tab");
    here.hash = name ? "item-panel-" + name : "";
    history.replaceState(null, "", here.pathname + here.search + here.hash);
  }
  var folds = document.querySelectorAll("details.item-fold[data-panel]");
  for (var f = 0; f < folds.length; f++) {
    (function (fold) {
      var s = fold.querySelector("summary");
      // Told by the press, not by "toggle": a fold the page opens itself says nothing.
      if (s) s.addEventListener("click", function (event) {
        // Drawn as tabs (S-2101), the open one stays open.
        if (fold.open && window.getComputedStyle && getComputedStyle(fold).display === "contents") {
          event.preventDefault();
          return;
        }
        keepFold(fold.open ? "" : fold.getAttribute("data-panel"));
      });
    })(folds[f]);
  }
  var openers = document.querySelectorAll("a[data-fold]");
  for (var q = 0; q < openers.length; q++) {
    openers[q].addEventListener("click", function (event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var name = this.getAttribute("data-fold") || "";
      var fold = document.getElementById("item-panel-" + name);
      if (!fold) return;
      event.preventDefault();
      fold.open = true;
      var s = fold.querySelector("summary");
      if (s) s.focus();
      if (fold.scrollIntoView) fold.scrollIntoView({ block: "start" });
      keepFold(name);
    });
  }
})();
`;

/**
 * A random block's script (S-1004), `/site/random.js`, right after it: the
 * page carries more records than it shows, in a `<template>` no browser
 * loads pictures from, so a page saved for every visitor still shows others
 * at each visit. Without scripts, the first few stay.
 */
export const RANDOM_SCRIPT = `"use strict";
(function () {
  var pools = document.querySelectorAll("template[data-random-more]");
  for (var i = 0; i < pools.length; i++) {
    var pool = pools[i];
    var shown = pool.previousElementSibling;
    var more = pool.content && pool.content.querySelector("ul");
    pool.removeAttribute("data-random-more");
    if (!shown || !more) continue;
    var left = shown.children.length;
    var cards = [].slice.call(shown.children).concat([].slice.call(more.children));
    shown.textContent = "";
    while (left-- > 0) shown.appendChild(cards.splice(Math.floor(Math.random() * cards.length), 1)[0]);
  }
})();
`;

/**
 * A long list of cards on a page (S-2490; John, 2026-12-27: "whenever we get
 * to a really large collection, maybe we have 50 or more"), `/site/lists.js`,
 * right after it: a box that leaves only the cards with what is typed in
 * them, and a switch to a plain list of their names. Its controls are in the
 * page, hidden until this runs, so without scripts every card shows. It
 * reads only what the page already says and sends nothing.
 */
export const LISTS_SCRIPT = `"use strict";
(function () {
  function plain(text) {
    var t = String(text || "").toLowerCase();
    return t.normalize ? t.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "") : t;
  }
  var all = document.querySelectorAll("[data-list-tools]");
  for (var i = 0; i < all.length; i++) (function (tools) {
    var list = tools.nextElementSibling;
    var box = tools.querySelector("input");
    var said = tools.querySelector("[aria-live]");
    var views = tools.querySelectorAll("button[data-view]");
    if (!list || !box || !said) return;
    var items = [].slice.call(list.children);
    var words = items.map(function (item) { return plain(item.textContent); });
    function narrow() {
      var asked = plain(box.value).split(/\\s+/).filter(Boolean);
      var shown = 0;
      items.forEach(function (item, n) {
        var fits = asked.every(function (w) { return words[n].indexOf(w) !== -1; });
        item.hidden = !fits;
        if (fits) shown++;
      });
      said.textContent = asked.length === 0 ? "" : (tools.getAttribute("data-shown") || "{n}/{total}")
        .replace("{n}", String(shown)).replace("{total}", String(items.length));
    }
    box.addEventListener("input", narrow);
    // Enter does what typing already did.
    box.addEventListener("keydown", function (event) { if (event.key === "Enter") event.preventDefault(); });
    for (var v = 0; v < views.length; v++) views[v].addEventListener("click", function () {
      var as = this.getAttribute("data-view");
      list.classList.toggle("as-list", as === "list");
      for (var o = 0; o < views.length; o++) views[o].setAttribute("aria-pressed", views[o] === this ? "true" : "false");
    });
    tools.hidden = false;
    if (box.value) narrow();
  })(all[i]);
})();
`;

/**
 * The map by year's slider (T-211), `/site/year-map.js`, right after it:
 * beside the year box, a slider that shows a year's map and list without
 * leaving the page; so do the box with its button, and "Every year" (S-3630).
 * Each year is the page the button opens without scripts. When a read fails
 * the page stays, and says so.
 */
export const YEAR_MAP_SCRIPT = `"use strict";
(function () {
  var form = document.querySelector("form[data-year-map]");
  if (!form || !window.fetch || !window.DOMParser) return;
  var box = form.querySelector("input[name=year]");
  var place = form.querySelector("[data-year-slider]");
  if (!box || !place) return;
  var map = form.parentNode;
  var every = form.querySelector("[data-year-every]");
  var said = map.querySelector("[data-year-said]");
  var slider = document.createElement("input");
  slider.type = "range";
  slider.min = box.min;
  slider.max = box.max;
  slider.value = box.value || box.max;
  slider.setAttribute("aria-label", place.getAttribute("data-year-slider"));
  place.appendChild(slider);
  place.hidden = false;
  var asked = 0;
  var wait;
  // A year's map and list in place of these, or every year's for "" (S-3630).
  function show(year) {
    clearTimeout(wait);
    var mine = ++asked;
    var address = form.action + "?view=map" + (year ? "&year=" + encodeURIComponent(year) : "");
    fetch(address, { headers: { accept: "text/html" }, credentials: "same-origin" })
      .then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
      .then(function (text) {
        if (mine !== asked) return;
        var page = new DOMParser().parseFromString(text, "text/html");
        ["[data-year-shown]", "[data-year-said]"].map(function (which) {
          var from = page.querySelector(which);
          var to = map.querySelector(which);
          if (!from || !to) throw new Error();
          return [to, [].slice.call(from.childNodes).map(function (n) { return document.importNode(n, true); })];
        }).forEach(function (part) {
          part[0].textContent = "";
          part[1].forEach(function (n) { part[0].appendChild(n); });
        });
        if (every) every.hidden = !year;
        map.dispatchEvent(new CustomEvent("oculus-map"));
        if (window.history && history.replaceState) history.replaceState(null, "", address);
      })
      // The page stays as it was; Show asks again.
      .catch(function () { if (mine === asked && said) said.textContent = said.getAttribute("data-failed") || ""; });
  }
  slider.addEventListener("input", function () {
    box.value = slider.value;
    clearTimeout(wait);
    wait = setTimeout(function () { show(slider.value); }, 400);
  });
  box.addEventListener("input", function () { if (box.value && box.validity.valid) slider.value = box.value; });
  // Only once the browser finds the year good: it says itself what is wrong.
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    show(box.value);
  });
  if (every) every.addEventListener("click", function (event) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    box.value = "";
    slider.value = box.max;
    show("");
    box.focus();
  });
})();
`;

/**
 * A tour's "Show where I am" (T-214), `/site/tour.js`, right after each tour.
 * The phone is asked where it is only once the button is pressed, and only
 * until it is pressed again; the dot and the nearest stop are worked out here
 * and nothing is sent, kept or put in the page's address. On an iPhone the
 * directions open its own map app.
 */
export const TOUR_SCRIPT = `"use strict";
(function () {
  var tours = document.querySelectorAll("[data-tour]:not([data-ready])");
  var apple = /iPhone|iPad|iPod/.test(navigator.userAgent);
  function meters(a, b) {
    var rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad;
    var dLng = (b.lng - a.lng) * rad;
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.pow(Math.sin(dLng / 2), 2);
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  for (var i = 0; i < tours.length; i++) (function (tour) {
    tour.setAttribute("data-ready", "");
    var stops = [].slice.call(tour.querySelectorAll(".tour-stops > li[data-lat]")).map(function (li) {
      return {
        lat: Number(li.getAttribute("data-lat")),
        lng: Number(li.getAttribute("data-lng")),
        title: li.querySelector("a").textContent,
        link: li.querySelector(".tour-directions")
      };
    });
    if (apple) stops.forEach(function (s) {
      if (s.link) s.link.href = "https://maps.apple.com/?daddr=" + s.lat + "," + s.lng +
        "&dirflg=" + (tour.getAttribute("data-tour") === "driving" ? "d" : "w");
    });
    var me = tour.querySelector("[data-tour-me]");
    var map = tour.querySelector("svg.map");
    if (!me || !navigator.geolocation || !window.isSecureContext || !stops.length) return;
    var button = me.querySelector("button");
    var said = me.querySelector("[aria-live]");
    var start = button.textContent;
    var watching = null;
    var dot = null;
    var last = "";
    me.hidden = false;
    function distance(m) {
      if (m < 300) return tour.getAttribute("data-short")
        .replace("{feet}", String(Math.max(50, Math.round(m * 3.28084 / 50) * 50)))
        .replace("{meters}", String(Math.max(10, Math.round(m / 10) * 10)));
      return tour.getAttribute("data-long")
        .replace("{miles}", String(Math.round(m / 160.9344) / 10))
        .replace("{km}", String(Math.round(m / 100) / 10));
    }
    function say(words) { if (words !== last) { last = words; said.textContent = words; } }
    function off() {
      if (watching !== null) navigator.geolocation.clearWatch(watching);
      watching = null;
      if (dot) dot.remove();
      dot = null;
      button.textContent = start;
    }
    // On a map that moves (S-3121) the dot is that map's.
    function show(at) { tour.dispatchEvent(new CustomEvent("oculus-here", { detail: at })); }
    function put(at) {
      if (tour.hasAttribute("data-live-on")) {
        if (dot && !dot.moving) dot.remove();
        dot = { moving: true, remove: function () { show(null); } };
        show(at);
        return true;
      }
      if (!map) return true;
      var scale = 256 * Math.pow(2, Number(map.getAttribute("data-map-zoom")));
      var lat = at.lat * Math.PI / 180;
      var x = (at.lng + 180) / 360 * scale - Number(map.getAttribute("data-map-left"));
      var y = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * scale - Number(map.getAttribute("data-map-top"));
      var box = map.viewBox.baseVal;
      if (!(x >= 0 && y >= 0 && x <= box.width && y <= box.height)) {
        if (dot) dot.remove();
        dot = null;
        return false;
      }
      if (!dot) {
        dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        dot.setAttribute("class", "me");
        dot.setAttribute("r", "9");
        dot.setAttribute("aria-hidden", "true");
        map.appendChild(dot);
      }
      dot.setAttribute("cx", String(Math.round(x)));
      dot.setAttribute("cy", String(Math.round(y)));
      return true;
    }
    button.addEventListener("click", function () {
      if (watching !== null) { off(); say(""); return; }
      say(tour.getAttribute("data-looking"));
      button.textContent = tour.getAttribute("data-stop");
      watching = navigator.geolocation.watchPosition(function (found) {
        if (watching === null) return;
        var at = { lat: found.coords.latitude, lng: found.coords.longitude };
        var near = stops.map(function (s) { return { stop: s, away: meters(at, s) }; })
          .sort(function (a, b) { return a.away - b.away; })[0];
        say((put(at) ? "" : tour.getAttribute("data-off") + " ") + tour.getAttribute("data-found")
          .replace("{distance}", distance(near.away)).replace("{stop}", near.stop.title));
      }, function (problem) {
        // One that couldn't be read yet may be next time; a refusal is final.
        if (problem.code === 1 || !dot) { off(); say(tour.getAttribute("data-refused")); }
      }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    });
  })(tours[i]);
})();
`;
