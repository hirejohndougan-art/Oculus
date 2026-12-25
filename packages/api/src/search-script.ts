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
 * - The item page's tabs (S-204, S-625) switch without a reload: every panel
 *   is in the page; a click shows its panel, hides the others, moves
 *   `aria-current` and puts the tab's own address in the address bar
 *   (`replaceState`), so a shared link still opens the same tab. A click
 *   with a modifier key (new tab or window) is left to the browser.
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
    function get(facet, typed, done) {
      if (!FACETS[facet]) return;
      var key = facet + "\\n" + typed;
      if (cache[key]) { done(cache[key]); return; }
      var x = new XMLHttpRequest();
      x.open("GET", base + "?facet=" + encodeURIComponent(facet) + "&q=" + encodeURIComponent(typed) +
        "&lang=" + encodeURIComponent(document.documentElement.lang || "en"));
      x.setRequestHeader("Accept", "application/json");
      x.onload = function () {
        if (x.status !== 200) return;
        var answer;
        try { answer = JSON.parse(x.responseText); } catch (e) { return; }
        if (!answer || !Array.isArray(answer.choices)) return;
        cache[key] = answer.choices;
        done(answer.choices);
      };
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
          });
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
  var panels = document.querySelectorAll("details.advanced-search");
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
  var tabs = document.querySelectorAll(".item-tabs a[data-tab]");
  function showTab(name) {
    var panels = document.querySelectorAll(".tab-panel[data-panel]");
    for (var p = 0; p < panels.length; p++) {
      panels[p].hidden = panels[p].getAttribute("data-panel") !== name;
    }
    for (var t = 0; t < tabs.length; t++) {
      if (tabs[t].getAttribute("data-tab") === name) tabs[t].setAttribute("aria-current", "page");
      else tabs[t].removeAttribute("aria-current");
    }
  }
  for (var q = 0; q < tabs.length; q++) {
    tabs[q].addEventListener("click", function (event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var name = this.getAttribute("data-tab") || "";
      if (!document.querySelector('.tab-panel[data-panel="' + name + '"]')) return;
      event.preventDefault();
      showTab(name);
      if (window.history && history.replaceState) history.replaceState(null, "", this.getAttribute("href"));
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
