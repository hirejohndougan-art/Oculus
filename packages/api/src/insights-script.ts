/**
 * The public pages' analytics script and the click map's (T-203, D-970),
 * sent from the site's own address, loaded only by pages that count.
 *
 * `/site/insights.js` reads what to do from its own tag. It never reads what
 * anyone types, and does nothing in a frame, for an automated browser, with
 * Do Not Track or Global Privacy Control, or after the visitor declined (or
 * before they accept, where the site asks first). Its own counts go in one
 * message as the page is left, so a page costs a shared host one small
 * request. Google's script is loaded only when counting is allowed, and is
 * told the page's address, and the one before it, without their queries (but
 * for campaign names): a search's words are in them.
 */
export const INSIGHTS_SCRIPT = `"use strict";
(function (w, d) {
  var S = d.currentScript, n = w.navigator;
  if (!S || w.top !== w.self) return;
  if (n.webdriver || n.doNotTrack === "1" || w.doNotTrack === "1" || n.globalPrivacyControl) return;
  var get = function (k) { return S.getAttribute("data-" + k) || ""; };
  var base = S.src.replace(/\\/site\\/insights\\.js.*$/, "");
  var root = base.slice(w.location.origin.length);
  var count = get("count") === "1", heat = get("heat") === "1", ask = get("ask") === "1";
  var google = get("google") ? get("google").split(" ") : [];
  var choice = get("choice"), notice = d.getElementById("oculus-notice");
  var device = w.innerWidth <= 600 ? 2 : w.innerWidth <= 1024 ? 1 : 0;
  var events = [], started = false, first = true, deepest = 0, sentDepth = false;
  var q = new URLSearchParams(w.location.search);

  // A beacon outlives the page; as JSON it carries this page's origin, which the server checks.
  function post(path, body) {
    var text = JSON.stringify(body);
    try {
      if (n.sendBeacon && n.sendBeacon(base + path, new Blob([text], { type: "application/json" }))) return;
    } catch (e) {}
    w.fetch(base + path, {
      method: "POST", keepalive: true, credentials: "same-origin", referrerPolicy: "same-origin",
      headers: { "content-type": "application/json" }, body: text,
    }).catch(function () {});
  }
  function allowed() { return choice === "all" || (choice !== "essential" && !ask); }
  function flush(leaving) {
    if (!count || !started || !allowed()) { events = []; return; }
    var depth = 0;
    if (heat && leaving && !sentDepth && deepest) { depth = deepest; sentDepth = true; }
    if (!first && !events.length && !depth) return;
    var ref = "";
    if (first) try { ref = d.referrer ? new URL(d.referrer).hostname : ""; } catch (e) {}
    post("/site/insights/hit", {
      page: get("page"), layout: get("layout"), token: get("token"), device: device,
      view: first, from: ref, source: (q.get("utm_source") || "").slice(0, 60),
      campaign: (q.get("utm_campaign") || "").slice(0, 100), cookies: !!n.cookieEnabled,
      depth: depth, events: events.splice(0, 50),
    });
    first = false;
  }
  function add(e) { events.push(e); if (events.length >= 50) flush(false); }

  function words(el) {
    return (el.getAttribute("aria-label") || el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  }
  var FILE = /\\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|zip|ics|epub|mp3|m4a|wav|mp4|mov|jpe?g|png|gif|webp|tiff?)$/i;
  function opened(t) {
    var a = t.closest("a[href]");
    if (!a) {
      var b = t.closest("button, summary, [role=button]");
      // A button in a form counts as the form it sends.
      if (b && !b.closest("form") && words(b)) add(["c", "button", words(b), words(b)]);
      return;
    }
    var href = a.getAttribute("href") || "";
    if (/^tel:/i.test(href)) return add(["c", "phone", href.slice(4), words(a)]);
    if (/^mailto:/i.test(href)) return add(["c", "email", href.slice(7).split("?")[0], words(a)]);
    if (!/^https?:$/.test(a.protocol) || href.charAt(0) === "#") return;
    var own = a.origin === w.location.origin && (root === "" || a.pathname === root || a.pathname.indexOf(root + "/") === 0);
    // Never what follows ? or #, which can hold what someone typed.
    var to = own ? a.pathname.slice(root.length) || "/" : a.host + a.pathname;
    var kind = a.hasAttribute("download") || FILE.test(a.pathname) ? "file" : own ? "page" : "out";
    add(["c", kind, to, words(a)]);
  }
  // Where a part is: its landmark, then its place among each parent's elements.
  function partOf(el) {
    var steps = [];
    while (el && el !== d.body) {
      if (el.id === "main") return ["main"].concat(steps).join("/");
      if (el.classList.contains("site-header")) return ["header"].concat(steps).join("/");
      if (el.classList.contains("site-footer")) return ["footer"].concat(steps).join("/");
      if (!el.parentElement) return "";
      steps.unshift(Array.prototype.indexOf.call(el.parentElement.children, el));
      el = el.parentElement;
    }
    return "";
  }
  function spot(e, t) {
    var svg = t.closest("svg"), el = svg ? svg.parentElement : t, part = el ? partOf(el) : "";
    if (!part || part.length > 160 || (!e.clientX && !e.clientY)) return;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var at = function (v) { return Math.max(0, Math.min(39, Math.floor(40 * v))); };
    add(["h", part, at((e.clientX - r.left) / r.width), at((e.clientY - r.top) / r.height)]);
  }
  function depth() {
    var h = d.documentElement.scrollHeight;
    if (h) deepest = Math.max(deepest, Math.min(10, Math.ceil((10 * (w.scrollY + w.innerHeight - 1)) / h)));
  }

  function toGoogle() {
    if (!google.length) return;
    var kept = new URLSearchParams();
    q.forEach(function (v, k) { if (/^(utm_[a-z_]+|gclid|gbraid|wbraid)$/.test(k)) kept.append(k, v); });
    var at = w.location.origin + w.location.pathname + (kept.toString() ? "?" + kept : "");
    w.dataLayer = w.dataLayer || [];
    w.gtag = function () { w.dataLayer.push(arguments); };
    w.gtag("js", new Date());
    var told = { page_location: at };
    // The page before may be a search of this site, with its words in its address.
    if (d.referrer) try { var b = new URL(d.referrer); told.page_referrer = b.origin + b.pathname; } catch (e) { told.page_referrer = ""; }
    google.forEach(function (id) { w.gtag("config", id, told); });
    var s = d.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(google[0]);
    d.head.appendChild(s);
  }
  function start() {
    if (started || !allowed()) return;
    started = true;
    toGoogle();
    if (!count) return;
    d.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target : null;
      if (!t || !e.isTrusted || t.closest("#oculus-notice")) return;
      if (heat) spot(e, t);
      opened(t);
    }, true);
    d.addEventListener("submit", function (e) {
      var f = e.target;
      if (f && f.method === "post" && f.action.indexOf(base + "/") === 0) add(["f", f.action.slice(base.length)]);
    }, true);
    if (heat) { depth(); w.addEventListener("scroll", depth, { passive: true }); }
    w.addEventListener("pagehide", function () { flush(true); });
    d.addEventListener("visibilitychange", function () { if (d.visibilityState === "hidden") flush(true); });
  }
  function choose(c) {
    choice = c;
    if (notice) notice.hidden = true;
    if (c === "essential") {
      events = [];
      google.forEach(function (id) { w["ga-disable-" + id] = true; });
      d.cookie.split("; ").forEach(function (pair) {
        var name = pair.split("=")[0];
        if (!/^_ga(_|$)/.test(name)) return;
        var host = w.location.hostname.split(".");
        d.cookie = name + "=;path=/;max-age=0";
        for (; host.length > 1; host.shift()) d.cookie = name + "=;path=/;max-age=0;domain=" + host.join(".");
      });
    }
    post("/site/insights/choice", { choice: c });
    start();
  }
  if (notice && !choice) {
    notice.hidden = false;
    notice.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-choice]");
      if (b) choose(b.getAttribute("data-choice"));
    });
  }
  // A page opened ahead of time counts when someone looks at it.
  if (d.prerendering) d.addEventListener("prerenderingchange", start, { once: true });
  else start();
})(window, document);
`;

/**
 * `/site/heatmap.js`, on the click map's page: shows the site's page in a
 * frame at the device's width and draws its clicks over it, faint to strong.
 * The page in the frame counts nothing, and is a picture only (`inert`).
 */
export const HEATMAP_SCRIPT = `"use strict";
(function (w, d) {
  var frame = d.getElementById("map-frame"), box = d.getElementById("map-box"), note = d.getElementById("map-note");
  var base = d.currentScript.src.replace(/\\/site\\/heatmap\\.js.*$/, "");
  var width = Number(frame.getAttribute("width")), map = null, canvas = null;
  function fit() {
    var scale = Math.min(1, box.clientWidth / width);
    frame.style.transform = "scale(" + scale + ")";
    frame.style.transformOrigin = "0 0";
    box.style.height = Math.ceil(frame.offsetHeight * scale) + "px";
  }
  function place(doc, part) {
    var steps = part.split("/");
    var el = steps[0] === "main" ? doc.getElementById("main") : doc.querySelector(".site-" + steps[0]);
    for (var i = 1; el && i < steps.length; i++) el = el.children[Number(steps[i])];
    return el;
  }
  // As tall as the page in it, so the map scrolls as one picture.
  function grow() {
    frame.style.height = Math.min(16000, frame.contentDocument.documentElement.scrollHeight) + "px";
    fit();
  }
  function paint() {
    grow();
    var doc = frame.contentDocument, win = frame.contentWindow;
    var high = Math.min(16000, doc.documentElement.scrollHeight), points = [], max = 0;
    canvas.width = width;
    canvas.height = high;
    map.spots.forEach(function (s) {
      var el = place(doc, s[0]), r = el && el.getBoundingClientRect();
      if (!r || !r.width || !r.height) return;
      points.push([r.left + win.scrollX + (r.width * (s[1] + 0.5)) / 40, r.top + win.scrollY + (r.height * (s[2] + 0.5)) / 40, s[3]]);
      max = Math.max(max, s[3]);
    });
    var g = canvas.getContext("2d");
    g.fillStyle = "rgba(255,255,255,.45)";
    g.fillRect(0, 0, width, high);
    points.sort(function (a, b) { return a[2] - b[2]; }).forEach(function (p) {
      var strong = Math.sqrt(p[2] / max), r = 14 + 14 * strong;
      var c = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
      c.addColorStop(0, "rgba(178,24,24," + (0.35 + 0.5 * strong) + ")");
      c.addColorStop(1, "rgba(178,24,24,0)");
      g.fillStyle = c;
      g.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r);
    });
    canvas.setAttribute("data-points", String(points.length));
  }
  function ready() {
    var doc = frame.contentDocument, mark = doc && doc.getElementById("oculus-map");
    if (!mark) { note.hidden = false; note.textContent = note.getAttribute("data-failed"); return; }
    grow();
    w.fetch(base + "/site/heatmap-data?page=" + encodeURIComponent(frame.getAttribute("data-page")) +
      "&device=" + frame.getAttribute("data-device") + "&layout=" + mark.getAttribute("data-layout"),
      { credentials: "same-origin", headers: { accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error("refused"); return r.json(); })
      .then(function (answer) {
        map = answer;
        d.getElementById("map-clicks").textContent = Number(map.clicks).toLocaleString();
        var all = map.scroll[0];
        d.querySelectorAll("[data-reached]").forEach(function (cell) {
          var n = map.scroll[Number(cell.getAttribute("data-reached")) - 1];
          cell.textContent = all ? Math.round((100 * n) / all) + "% (" + n.toLocaleString() + ")" : "0";
        });
        if (map.layout && map.layout !== mark.getAttribute("data-layout")) {
          note.hidden = false;
          note.textContent = note.getAttribute("data-older");
        }
        canvas = doc.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        var style = { position: "absolute", left: "0", top: "0", zIndex: "2147483000", pointerEvents: "none", maxWidth: "none" };
        Object.keys(style).forEach(function (k) { canvas.style[k] = style[k]; });
        doc.body.appendChild(canvas);
        paint();
        // Pictures and fonts change the page's height as they arrive.
        var last = doc.documentElement.scrollHeight;
        new frame.contentWindow.ResizeObserver(function () {
          if (doc.documentElement.scrollHeight === last) return;
          last = doc.documentElement.scrollHeight;
          paint();
        }).observe(doc.body);
      })
      .catch(function () { note.hidden = false; note.textContent = note.getAttribute("data-failed"); });
  }
  fit();
  w.addEventListener("resize", fit);
  frame.addEventListener("load", ready);
  frame.src = base + frame.getAttribute("data-page") + "?oculus-map=1";
})(window, document);
`;

/** The click map's own page. */
export const HEATMAP_CSS = `:root{color-scheme:light}
body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1b2430;background:#f4f6f9}
.skip{position:absolute;left:-999rem}
.skip:focus{left:1rem;top:1rem;background:#fff;padding:.5rem}
.map-page{padding:1rem 1.25rem;max-width:110rem;margin:0 auto}
h1{font-size:1.4rem;margin:0 0 .25rem}
.map-form{display:flex;flex-wrap:wrap;gap:.75rem;align-items:end;margin:1rem 0}
.map-form label{display:grid;gap:.25rem;font-weight:600}
select,button{font:inherit;padding:.45rem .7rem;border:1px solid #6b7787;border-radius:6px;background:#fff;color:inherit;max-width:100%}
button{background:#1d4f91;border-color:#1d4f91;color:#fff;cursor:pointer}
:focus-visible{outline:3px solid #1d4f91;outline-offset:2px}
.map-grid{display:grid;grid-template-columns:minmax(0,1fr) 17rem;gap:1.25rem;align-items:start}
@media (max-width:60rem){.map-grid{grid-template-columns:minmax(0,1fr)}}
#map-box{overflow:hidden;background:#fff;border:1px solid #c5ccd6}
#map-frame{display:block;border:0;background:#fff}
.map-side{background:#fff;border:1px solid #c5ccd6;border-radius:8px;padding:.75rem 1rem}
.map-side h2{font-size:1.05rem;margin:.25rem 0}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:.35rem 0;border-top:1px solid #dde2e9;font-weight:400}
td{text-align:right;font-variant-numeric:tabular-nums}
.map-note{background:#fff4d6;border:1px solid #b98a00;border-radius:6px;padding:.5rem .75rem}
`;
