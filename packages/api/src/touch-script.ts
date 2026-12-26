/**
 * The touch screen's script (T-207q), at `/site/touch.js`: when nobody has
 * used an exhibit's touch screen for the time the exhibit sets, it asks
 * "Are you still there?" and, unless someone answers, goes back to the
 * start. Nothing else: every page works without it.
 *
 * - Any touch, key, scroll or change counts as use, and so does a recording
 *   that is playing.
 * - The question is a modal dialog, open for 30 seconds: its button, Escape
 *   or a touch anywhere keeps the visitor where they were, with the focus
 *   where it was. Its words are said once as it opens and once more 10
 *   seconds before the end.
 * - It goes back only once the start answers, so a tablet that lost its
 *   connection never shows the browser's own error page, which nobody at a
 *   locked tablet could leave. It keeps trying.
 * - A start page nobody has touched is read again every half hour, so it
 *   shows what was published since.
 */
export const TOUCH_SCRIPT = `(function () {
  "use strict";
  var box = document.getElementById("touch-idle");
  if (!box || typeof box.showModal !== "function") return;
  // The way back to the start is a link in the question, so it also works by hand.
  var home = box.querySelector("a[data-home]");
  var idle = Number(box.getAttribute("data-idle")) * 1000;
  var warn = Number(box.getAttribute("data-warn")) * 1000;
  // Only a page of this same exhibit's touch screen, never another address.
  if (!home || home.origin !== location.origin || !/\\/touch$/.test(home.pathname)) return;
  if (!(idle > 0) || !(warn > 0)) return;
  var REFRESH = 30 * 60 * 1000;
  var count = box.querySelector("[data-count]");
  var soon = box.querySelector("[data-soon]");
  var words = soon ? soon.getAttribute("data-soon") : "";
  var last = Date.now();
  var opened = 0;
  var used = false;
  var leaving = false;
  var atStart = location.pathname.replace(/\\/$/, "") === home.pathname;

  function busy() {
    var media = document.querySelectorAll("audio, video");
    for (var i = 0; i < media.length; i++) if (!media[i].paused && !media[i].ended) return true;
    return false;
  }
  function use() {
    used = true;
    last = Date.now();
    // Someone came back while the start was being asked for.
    if (!box.open) leaving = false;
  }
  function leave() {
    if (leaving) return;
    leaving = true;
    var there = home.href;
    // Asked for as a page, or the server answers that there is no such data.
    fetch(there, { cache: "no-store", credentials: "same-origin", headers: { accept: "text/html" } }).then(
      function (reply) {
        if (!reply.ok) throw new Error("not now");
        if (leaving) location.replace(there);
      }
    ).catch(function () {
      // Not reachable now: the page stays, and it is tried again after another wait.
      leaving = false;
      last = Date.now();
      if (box.open) box.close();
    });
  }
  function ask() {
    opened = Date.now();
    if (soon) soon.textContent = "";
    if (count) count.textContent = String(Math.round(warn / 1000));
    box.showModal();
  }
  function tick() {
    var now = Date.now();
    if (box.open) {
      var left = Math.max(0, Math.ceil((opened + warn - now) / 1000));
      if (count) count.textContent = String(left);
      if (soon && left <= 10 && !soon.textContent) soon.textContent = words;
      if (left === 0) leave();
      return;
    }
    if (busy()) {
      last = now;
      return;
    }
    if (atStart && !used) {
      if (now - last >= REFRESH) leave();
      return;
    }
    if (now - last >= idle) ask();
  }
  ["pointerdown", "pointermove", "keydown", "wheel", "input", "scroll"].forEach(function (name) {
    document.addEventListener(name, use, { passive: true, capture: true });
  });
  // A touch beside the question answers it too; the browser gives the focus back itself.
  box.addEventListener("pointerdown", function (event) {
    if (event.target === box) box.close();
  });
  box.addEventListener("close", function () {
    leaving = false;
    use();
  });
  box.querySelector("button").addEventListener("click", function () { box.close(); });
  // A page the browser kept (Back) starts its wait again.
  window.addEventListener("pageshow", function () {
    last = Date.now();
    if (box.open) box.close();
  });
  setInterval(tick, 1000);
})();
`;
