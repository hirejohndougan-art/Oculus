/**
 * What makes an exhibit's cards a deck (S-3800), `/site/cards.js`, linked
 * only by a page that has some. Without it they are every card, one under
 * another.
 *
 * One card shows at a time. The strip on each side of it goes back or on,
 * and so do a swipe, the arrow keys and the buttons under it on a phone; the
 * bars and All cards go to any. The card shown is in the address (`#card-…`),
 * so a link to one opens there, and Back still leaves the page. The cards
 * beside it can't be reached until they are shown. Positions are set only
 * through the CSS object model (the page policy allows no inline styles).
 */
export const CARDS_SCRIPT = `"use strict";
(function () {
  var decks = [].slice.call(document.querySelectorAll("[data-cards]"));
  decks.forEach(function (box) {
    var track = box.querySelector(".bpb-cards__track");
    var cards = track ? [].slice.call(track.children) : [];
    if (cards.length < 2) return;
    function all(name) { return [].slice.call(box.querySelectorAll("[data-cards-" + name + "]")); }
    var backs = all("back"), nexts = all("next"), bars = all("go"), picks = all("pick");
    var every = all("all")[0], foot = all("foot")[0];
    var count = box.querySelector(".bpb-cards__count");
    var at = 0, grid = false, last = cards.length - 1;
    // Cards go the way the page reads.
    var way = getComputedStyle(box).direction === "rtl" ? 1 : -1;
    function place(id) {
      for (var i = 0; i < cards.length; i++) if (id && cards[i].id === id) return i;
      return -1;
    }
    function soon(card) {
      var img = card && card.querySelector("img[loading]");
      if (img) img.loading = "eager";
    }
    function show() {
      track.style.setProperty("--bpb-at", String(at * way));
      cards.forEach(function (card, i) {
        card.classList.toggle("is-on", i === at);
        card.inert = !grid && i !== at;
      });
      [at - 1, at, at + 1].forEach(function (i) { soon(cards[i]); });
      bars.forEach(function (bar, i) {
        bar.classList.toggle("is-past", i <= at);
        if (i === at) bar.setAttribute("aria-current", "true");
        else bar.removeAttribute("aria-current");
      });
      var held = document.activeElement;
      backs.forEach(function (b) {
        if (b.classList.contains("bpb-cards__side")) b.hidden = grid || at === 0;
        else b.disabled = at === 0;
      });
      nexts.forEach(function (b) {
        if (b.classList.contains("bpb-cards__side")) b.hidden = grid || at === last;
        else b.textContent = b.getAttribute(at === last ? "data-again" : "data-next");
      });
      // The button pressed went away: the keyboard goes to the one beside it.
      if (held && (held.hidden || held.disabled) && box.contains(held)) {
        var other = (at === 0 ? nexts : backs).filter(function (b) { return b.offsetParent !== null; })[0];
        if (other) other.focus();
      }
      if (count) count.textContent = (count.getAttribute("data-of") || "")
        .replace("{n}", String(at + 1)).replace("{total}", String(cards.length));
      var story = cards[at].querySelector(".bpb-cards__story");
      if (story) {
        story.scrollTop = 0;
        // Reached with the keyboard when there is more of it than shows.
        if (!grid && story.scrollHeight > story.clientHeight + 1) story.tabIndex = 0;
        else story.removeAttribute("tabindex");
      }
    }
    function go(i, quiet) {
      var to = Math.max(0, Math.min(last, i));
      if (to !== at && !quiet) {
        try { history.replaceState(history.state, "", "#" + cards[to].id); } catch (e) { /* A page shown from a file. */ }
      }
      at = to;
      show();
    }
    function spread(on) {
      grid = on;
      box.classList.toggle("is-all", on);
      every.setAttribute("aria-pressed", String(on));
      every.textContent = every.getAttribute(on ? "data-close" : "data-all");
      picks.forEach(function (b) { b.hidden = !on; });
      show();
      if (on) picks[at].focus();
    }
    box.classList.add("is-deck");
    foot.hidden = false;
    backs.concat(nexts, bars, every).forEach(function (b) { b.hidden = false; });
    backs.forEach(function (b) { b.addEventListener("click", function () { go(at - 1); }); });
    nexts.forEach(function (b) {
      b.addEventListener("click", function () {
        go(at === last && !b.classList.contains("bpb-cards__side") ? 0 : at + 1);
      });
    });
    bars.forEach(function (b, i) {
      b.addEventListener("click", function () {
        if (grid) spread(false);
        go(i);
      });
    });
    picks.forEach(function (b, i) {
      b.addEventListener("click", function () {
        spread(false);
        go(i);
        every.focus({ preventScroll: true });
      });
    });
    every.addEventListener("click", function () {
      var on = !grid;
      spread(on);
      if (!on) every.focus();
    });
    // The arrow keys, while nothing else on the page uses them.
    document.addEventListener("keydown", function (event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      var on = event.target;
      var mine = box.contains(on);
      if (!mine && (decks.length > 1 || (on !== document.body && on.id !== "main"))) return;
      if (document.querySelector("dialog[open]")) return;
      if (grid) {
        if (event.key === "Escape") {
          spread(false);
          every.focus();
        }
        return;
      }
      var by = event.key === "ArrowRight" ? -way : event.key === "ArrowLeft" ? way : 0;
      if (!by) return;
      event.preventDefault();
      go(at + by);
    });
    // A swipe, with a finger or a pen. Up and down still scroll the page.
    var from = null, moved = false;
    function drag(by) {
      box.classList.toggle("is-moving", by !== null);
      track.style.setProperty("--bpb-by", (by || 0) + "px");
    }
    track.addEventListener("pointerdown", function (event) {
      moved = false;
      if (grid || event.pointerType === "mouse" || !event.isPrimary) return;
      from = event.clientX;
    });
    track.addEventListener("pointermove", function (event) {
      if (from === null || !event.isPrimary) return;
      var by = event.clientX - from;
      if (!moved && Math.abs(by) < 10) return;
      if (!moved) {
        moved = true;
        try { track.setPointerCapture(event.pointerId); } catch (e) { /* The finger is gone already. */ }
      }
      var end = by * way > 0 ? at === last : at === 0;
      drag(end ? by / 4 : by);
    });
    track.addEventListener("pointerup", function (event) {
      if (from === null) return;
      var by = event.clientX - from;
      from = null;
      if (!moved) return;
      drag(null);
      if (Math.abs(by) > 50) go(at + (by * way > 0 ? 1 : -1));
    });
    track.addEventListener("pointercancel", function () {
      from = null;
      drag(null);
    });
    // The end of a swipe isn't a press on the photo or link under it.
    track.addEventListener("click", function (event) {
      if (!moved) return;
      moved = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    // The photo viewer closed on another card's photo (/site/exhibit.js).
    track.addEventListener("photoback", function (event) {
      for (var i = 0; i < cards.length; i++) if (cards[i].contains(event.target)) go(i);
    });
    function asked(quiet) {
      var i = place(decodeURIComponent(location.hash.slice(1)));
      if (i === -1) return false;
      if (grid) spread(false);
      go(i, quiet);
      return true;
    }
    window.addEventListener("hashchange", function () { asked(true); });
    window.addEventListener("resize", show);
    if (!asked(true)) show();
    // Placed before it may move, so it doesn't slide in.
    requestAnimationFrame(function () { box.classList.add("is-ready"); });
  });
})();
`;
