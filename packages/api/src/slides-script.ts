/**
 * What turns a page's or header's slides (S-2510), `/site/slides.js`, for the
 * Slides elements staff set to turn by themselves. Without it they are slides
 * to scroll. It never moves by itself for someone who asked for less motion,
 * waits while the slides are pointed at, have the keyboard or can't be seen,
 * and has a Pause button (WCAG 2.2.2).
 */
export const SLIDES_SCRIPT = `"use strict";
(function () {
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  [].slice.call(document.querySelectorAll("[data-turns]")).forEach(function (box) {
    var wait = Number(box.getAttribute("data-turns")) * 1000;
    var view = box.querySelector(".bpb-carousel__viewport");
    var button = box.querySelector(".bpb-carousel__pause");
    var slides = [].slice.call(box.querySelectorAll(".bpb-carousel__slide"));
    if (!view || !button || slides.length < 2 || !(wait > 0)) return;
    var paused = calm.matches;
    var over = false;
    var inside = false;
    var timer;
    function next() {
      clearTimeout(timer);
      if (!paused && !over && !inside && !document.hidden) timer = setTimeout(turn, wait);
    }
    // The one after the slide now nearest the start, wherever a visitor left it.
    function turn() {
      var start = view.getBoundingClientRect().left;
      var lefts = slides.map(function (slide) { return slide.getBoundingClientRect().left - start; });
      var at = 0;
      lefts.forEach(function (left, i) { if (Math.abs(left) < Math.abs(lefts[at])) at = i; });
      view.scrollBy({ left: lefts[(at + 1) % slides.length], behavior: "smooth" });
      next();
    }
    function said() {
      button.textContent = button.getAttribute(paused ? "data-play" : "data-pause");
    }
    button.hidden = false;
    button.addEventListener("click", function () {
      paused = !paused;
      said();
      next();
    });
    view.addEventListener("mouseenter", function () { over = true; next(); });
    view.addEventListener("mouseleave", function () { over = false; next(); });
    view.addEventListener("focusin", function () { inside = true; next(); });
    view.addEventListener("focusout", function () { inside = false; next(); });
    view.addEventListener("touchstart", next, { passive: true });
    document.addEventListener("visibilitychange", next);
    calm.addEventListener("change", function () {
      if (!calm.matches) return;
      paused = true;
      said();
      next();
    });
    said();
    next();
  });
})();
`;
