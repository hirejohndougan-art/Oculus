/**
 * What fades a page's exhibit cards (S-1320), `/site/exhibit-cards.js`, right
 * after them. Without it the cards are a row to scroll. It never moves by
 * itself for someone who asked for less motion, stops while a card is pointed
 * at or has the keyboard, and has a Pause button (WCAG 2.2.2). Only the card
 * that is seen can be reached.
 */
export const CARDS_SCRIPT = `"use strict";
(function () {
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  [].slice.call(document.querySelectorAll("[data-xcards]")).forEach(function (box) {
    var wait = Number(box.getAttribute("data-xcards")) * 1000;
    box.removeAttribute("data-xcards");
    var items = [].slice.call(box.querySelectorAll(".xcards-item"));
    var bar = box.querySelector(".xcards-bar");
    if (!bar || !(wait > 0)) return;
    var play = bar.querySelector(".xcards-play");
    var dots = [].slice.call(bar.querySelectorAll(".xcards-dot"));
    var seen = items.map(function () { return -1; });
    var at = 0;
    var paused = calm.matches;
    var over = false;
    var inside = false;
    var timer;
    function next() {
      clearTimeout(timer);
      if (!paused && !over && !inside) timer = setTimeout(function () { show((at + 1) % items.length); }, wait);
    }
    // One not seen yet is asked for as its turn comes, so a page asks for one
    // or two at a time; a busy server's refusal is asked again, twice at most.
    function ask(img) {
      var src = img && img.getAttribute("data-src");
      if (!src) return;
      img.removeAttribute("data-src");
      img.src = src;
    }
    function again(img) {
      var left = 2;
      function retry() {
        if (left-- > 0) setTimeout(function () { img.src = img.getAttribute("src"); }, 1500);
      }
      img.addEventListener("error", retry);
      if (img.getAttribute("src") && img.complete && !img.naturalWidth) retry();
    }
    function photosOf(n) {
      return items[n].querySelectorAll(".xcard-photos img");
    }
    function photo(n) {
      var photos = photosOf(n);
      if (photos.length) ask(photos[seen[n] % photos.length]);
      for (var i = 0; i < photos.length; i++) photos[i].classList.toggle("is-on", i === seen[n] % photos.length);
    }
    function show(n) {
      seen[n]++;
      photo(n);
      at = n;
      items.forEach(function (item, i) {
        item.classList.toggle("is-on", i === n);
        item.inert = i !== n;
      });
      dots.forEach(function (dot, i) {
        if (i === n) dot.setAttribute("aria-current", "true");
        else dot.removeAttribute("aria-current");
      });
      setTimeout(function () {
        var after = (n + 1) % items.length;
        var photos = photosOf(after);
        if (photos.length) ask(photos[(seen[after] + 1) % photos.length]);
      }, 1500);
      next();
    }
    function said() {
      play.textContent = play.getAttribute(paused ? "data-play" : "data-pause");
    }
    items.forEach(function (item, n) {
      [].slice.call(photosOf(n)).forEach(function (img, i) {
        again(img);
        if (n + i === 0 || !img.getAttribute("src")) return;
        img.setAttribute("data-src", img.getAttribute("src"));
        img.removeAttribute("src");
        img.removeAttribute("loading");
      });
    });
    box.classList.add("xcards-fading");
    bar.hidden = false;
    dots.forEach(function (dot, i) {
      dot.addEventListener("click", function () { show(i); });
    });
    play.addEventListener("click", function () {
      paused = !paused;
      said();
      next();
    });
    var list = box.querySelector(".xcards-list");
    list.addEventListener("mouseenter", function () { over = true; next(); });
    list.addEventListener("mouseleave", function () { over = false; next(); });
    list.addEventListener("focusin", function () { inside = true; next(); });
    list.addEventListener("focusout", function () { inside = false; next(); });
    calm.addEventListener("change", function () {
      if (!calm.matches) return;
      paused = true;
      said();
      next();
    });
    said();
    show(0);
  });
})();
`;
