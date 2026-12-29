/**
 * The drawing pad and steps for the deed of gift form (T-067c2a, T-067c2b,
 * D-147, D-150): the only script any public page loads, written here and served as it is
 * (`scriptAsset`) from the site's own host at `/deed-of-gift/sign.js`, on
 * the form page only (`script-src 'self'`).
 *
 * For each signature or initials block (`.sign[data-block]`) it adds a
 * drawing area (a canvas; finger, stylus or mouse through pointer events)
 * and a Clear button, and on submit writes what was drawn into the block's
 * hidden `d.<block>` field as `{ kind: "drawn", width, height, strokes }`:
 * whole-number points in a 1000 × 300 box, within D-150's limits (64
 * strokes, 2,000 points a stroke, 10,000 in all; a tap of one point isn't a
 * stroke). While something is drawn the typed name isn't required (it is
 * again once the drawing is cleared), and a drawing sent back with a form
 * shown again is drawn again. One finger or pen draws at a time: a palm or
 * a second finger on the pad adds nothing (S-1754).
 *
 * On a small screen (40em or narrower) it shows the form's steps
 * (`.step`) one at a time, with "Step n of N", Back, and Next (which first
 * asks the browser to check that step's fields); the send button is on the
 * last step, a form shown again opens at the first step with a problem (its
 * words, whatever kind of question they are beside, S-1753), and
 * a field the browser finds wrong on sending brings its step back. Wider,
 * or without script, the whole form shows.
 *
 * Photos and files (T-067c2c2, D-158): for each file block (`.files`) it
 * adds a file chooser and sends each chosen file at once to
 * `<form action>/files` (the page's own origin, `connect-src 'self'`) with
 * the page's seal, lists what was sent with a Remove button each, and keeps
 * their IDs in the hidden `f.<block>` field; the form waits for files still
 * being sent. That it waits, and a file that couldn't be sent, are also said
 * beside the send button, since the file's own step may be out of sight (S-1753).
 *
 * Its words (T-089) are one language's table from `deed-form-words.ts`,
 * written into the script as JSON by the server (`signScript`): one script
 * per language, each at its own address (`signScriptPath`), none of it from
 * a request or the page. A file problem's words come from the server's JSON
 * answer and are shown as text.
 *
 * It sends nothing else, reads nothing else from the page and runs no code
 * from the page. The typed name stays beside it: without
 * the script, or for anyone who can't draw, the form works as before
 * (WCAG 2.1 AA).
 */
import { ENGLISH_WORDS, type DeedScriptWords } from "./deed-form-words.js";

/**
 * A words table as a JavaScript literal: JSON, with the characters that
 * could end a script or a line in older engines written as escapes.
 */
function literal(words: DeedScriptWords): string {
  return JSON.stringify(words).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** The form's script with its words in one language. */
export function signScript(words: DeedScriptWords): string {
  return `"use strict";
(function () {
  var W = ${literal(words)};
  function say2(text, values) {
    return text.replace(/\\{(n|of|title|name)\\}/g, function (whole, key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : whole;
    });
  }
  var WIDTH = 1000, HEIGHT = 300, MAX_STROKES = 64, MAX_STROKE = 2000, MAX_POINTS = 10000;
  function pad(box) {
    var block = box.getAttribute("data-block");
    var field = document.getElementById("d." + block);
    if (!block || !field) return;
    var canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.className = "sign-pad";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", W.padLabel);
    var clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = W.clear;
    box.appendChild(canvas);
    box.appendChild(clear);
    var ctx = canvas.getContext("2d");
    var strokes = [], current = null, points = 0, finger = null;
    // The typed name: needed only while nothing is drawn.
    var typed = document.getElementById("a." + block);
    var needed = typed !== null && typed.required;
    var hint = box.parentNode.querySelector("[data-sign-hint]");
    if (hint) hint.textContent = W.drawOrType;
    function at(event) {
      var r = canvas.getBoundingClientRect();
      var x = Math.round(((event.clientX - r.left) / r.width) * WIDTH);
      var y = Math.round(((event.clientY - r.top) / r.height) * HEIGHT);
      return [Math.max(0, Math.min(WIDTH, x)), Math.max(0, Math.min(HEIGHT, y))];
    }
    function draw() {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#111111";
      for (var s = 0; s < strokes.length; s++) {
        var p = strokes[s];
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        for (var i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        ctx.stroke();
      }
    }
    function save() {
      var kept = [];
      for (var s = 0; s < strokes.length; s++) if (strokes[s].length >= 4) kept.push(strokes[s]);
      field.value = kept.length === 0 ? "" : JSON.stringify({ kind: "drawn", width: WIDTH, height: HEIGHT, strokes: kept });
      if (needed) typed.required = kept.length === 0;
    }
    // A drawing sent back with a form shown again (after a problem) is drawn again.
    try {
      var back = field.value === "" ? null : JSON.parse(field.value);
      if (back && back.width === WIDTH && back.height === HEIGHT && Array.isArray(back.strokes)) {
        for (var k = 0; k < back.strokes.length && k < MAX_STROKES; k++) {
          var one = back.strokes[k];
          if (!Array.isArray(one) || one.length < 4 || points + one.length / 2 > MAX_POINTS) continue;
          var copy = [];
          for (var q = 0; q + 1 < one.length && q < MAX_STROKE * 2; q += 2) {
            if (typeof one[q] === "number" && typeof one[q + 1] === "number") copy.push(one[q], one[q + 1]);
          }
          if (copy.length >= 4) { strokes.push(copy); points += copy.length / 2; }
        }
      }
    } catch (e) {
      strokes = [];
    }
    draw();
    save();
    canvas.addEventListener("pointerdown", function (event) {
      if (current !== null || strokes.length >= MAX_STROKES || points >= MAX_POINTS) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      finger = event.pointerId;
      current = at(event);
      strokes.push(current);
      points += 1;
    });
    canvas.addEventListener("pointermove", function (event) {
      if (current === null || event.pointerId !== finger) return;
      if (current.length / 2 >= MAX_STROKE || points >= MAX_POINTS) return;
      var p = at(event);
      var n = current.length;
      if (current[n - 2] === p[0] && current[n - 1] === p[1]) return;
      current.push(p[0], p[1]);
      points += 1;
      draw();
    });
    function end(event) {
      if (current === null || event.pointerId !== finger) return;
      current = null;
      save();
    }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    clear.addEventListener("click", function () {
      strokes = [];
      points = 0;
      draw();
      save();
    });
  }
  var boxes = document.querySelectorAll(".sign[data-block]");
  for (var b = 0; b < boxes.length; b++) pad(boxes[b]);

  // Steps on small screens (T-067c2b): one step at a time, Back and Next.
  function steps(form) {
    var parts = form.querySelectorAll(".step");
    var send = form.querySelector(".send");
    if (parts.length < 2 || !send || !window.matchMedia) return;
    var small = window.matchMedia("(max-width: 40em)");
    var count = document.createElement("p");
    count.className = "step-count";
    count.tabIndex = -1;
    form.insertBefore(count, parts[0]);
    var navs = [], at = 0;
    function valid(part) {
      var controls = part.querySelectorAll("input, textarea, select");
      for (var c = 0; c < controls.length; c++) {
        if (!controls[c].checkValidity()) {
          controls[c].reportValidity();
          return false;
        }
      }
      return true;
    }
    function show(i, focus) {
      at = i;
      var one = small.matches;
      for (var k = 0; k < parts.length; k++) {
        parts[k].hidden = one && k !== i;
        navs[k].hidden = !one;
      }
      send.hidden = one && i !== parts.length - 1;
      count.hidden = !one;
      count.textContent = say2(W.step, { n: i + 1, of: parts.length, title: parts[i].getAttribute("data-step-title") || "" });
      if (one && focus) {
        count.focus();
        count.scrollIntoView();
      }
    }
    function button(text, to, check) {
      var it = document.createElement("button");
      it.type = "button";
      it.textContent = text;
      it.addEventListener("click", function () {
        if (!check || valid(parts[at])) show(to, true);
      });
      return it;
    }
    for (var i = 0; i < parts.length; i++) {
      var nav = document.createElement("p");
      nav.className = "step-nav";
      if (i > 0) nav.appendChild(button(W.back, i - 1, false));
      if (i < parts.length - 1) nav.appendChild(button(W.next, i + 1, true));
      parts[i].appendChild(nav);
      navs.push(nav);
    }
    // A field the browser finds wrong on sending is shown with its step.
    form.addEventListener("invalid", function (event) {
      for (var k = 0; k < parts.length; k++) if (parts[k].contains(event.target) && k !== at) show(k, false);
    }, true);
    // A form shown again with problems opens at the first step that has one.
    var start = 0;
    for (var p = 0; p < parts.length; p++) {
      if (parts[p].querySelector(".problem")) {
        start = p;
        break;
      }
    }
    var change = function () { show(at, false); };
    if (small.addEventListener) small.addEventListener("change", change);
    else if (small.addListener) small.addListener(change);
    show(start, false);
  }
  var forms = document.querySelectorAll("form.deed-form");
  for (var f = 0; f < forms.length; f++) steps(forms[f]);

  // Photos and files (T-067c2c2, D-158): each one sent as it is chosen, to
  // this page's own address, held for this page's seal; the form sends
  // their IDs. Nothing else is sent, and nothing comes back but the file's
  // ID, name and size, or a problem in plain words.
  var MAX_FILE = 25 * 1024 * 1024;
  var sending = 0;
  function files(form, box) {
    var block = box.getAttribute("data-block");
    var field = document.getElementById("f." + block);
    var beside = form.querySelector(".send-status");
    var sealInput = form.querySelector("input[name=seal]");
    if (!block || !field || !sealInput) return;
    // The form's address, and its query (a donor's link's secret, T-067d1), kept apart.
    var whole = form.getAttribute("action") || "";
    var cut = whole.indexOf("?");
    var action = cut === -1 ? whole : whole.slice(0, cut);
    var query = cut === -1 ? "" : whole.slice(cut);
    var list = box.querySelector(".file-list");
    var status = box.querySelector(".file-status");
    var hint = box.querySelector("[data-files-hint]");
    if (hint) hint.textContent = W.filesHint;
    var input = document.createElement("input");
    input.type = "file";
    input.id = "file." + block;
    input.multiple = true;
    input.accept = "image/*,application/pdf,text/plain,.txt,.csv";
    if (hint) {
      hint.id = "fh." + block;
      input.setAttribute("aria-describedby", hint.id);
      box.insertBefore(hint, box.firstChild);
    }
    box.insertBefore(input, list);
    function ids() {
      var out = [];
      var items = list.querySelectorAll("li[data-file-id]");
      for (var i = 0; i < items.length; i++) out.push(items[i].getAttribute("data-file-id"));
      field.value = out.join(",");
    }
    function say(text) {
      if (status) status.textContent = text;
    }
    // A file that couldn't be sent: said here and beside the send button.
    function failed(text) {
      say(text);
      if (beside) beside.textContent = text;
    }
    function removable(item) {
      var off = document.createElement("button");
      off.type = "button";
      off.textContent = W.remove;
      off.setAttribute("aria-label", say2(W.removeNamed, { name: item.getAttribute("data-file-name") || item.firstChild.textContent }));
      off.addEventListener("click", function () {
        var id = item.getAttribute("data-file-id");
        off.disabled = true;
        fetch(action + "/files/" + encodeURIComponent(id) + query, {
          method: "DELETE",
          headers: { "x-oculus-form-seal": sealInput.value },
          credentials: "same-origin",
        }).then(function (r) {
          if (r.ok || r.status === 404) {
            item.parentNode.removeChild(item);
            ids();
            say(W.removed);
          } else {
            off.disabled = false;
            return r.json().then(function (j) { say(j.message || W.notRemoved); });
          }
        }).catch(function () {
          off.disabled = false;
          say(W.notRemovedConnection);
        });
      });
      item.appendChild(document.createTextNode(" "));
      item.appendChild(off);
    }
    var shown = list.querySelectorAll("li[data-file-id]");
    for (var k = 0; k < shown.length; k++) removable(shown[k]);
    function size(bytes) {
      return bytes < 1000000 ? Math.max(1, Math.round(bytes / 1000)) + " KB" : (bytes / 1000000).toFixed(1) + " MB";
    }
    function send(file) {
      if (file.size > MAX_FILE) {
        failed(say2(W.tooLarge, { name: file.name }));
        return;
      }
      sending++;
      say(say2(W.sending, { name: file.name }));
      fetch(action + "/files" + query, {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-oculus-form-seal": sealInput.value,
          "x-oculus-file-block": block,
          "x-oculus-file-name": encodeURIComponent(file.name),
        },
        credentials: "same-origin",
        body: file,
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok || !j.file) {
            failed(file.name + ": " + (j.message || W.notSentWhy));
            return;
          }
          if (!list.querySelector('li[data-file-id="' + j.file.id + '"]')) {
            var item = document.createElement("li");
            item.setAttribute("data-file-id", j.file.id);
            item.setAttribute("data-file-name", j.file.name);
            item.appendChild(document.createTextNode(j.file.name + " (" + size(j.file.size) + ")"));
            removable(item);
            list.appendChild(item);
            ids();
          }
          say(say2(W.sent, { name: j.file.name }));
        });
      }).catch(function () {
        failed(say2(W.notSentConnection, { name: file.name }));
      }).then(function () {
        sending--;
        // Nothing left to wait for.
        if (sending === 0 && beside && beside.textContent === W.wait) beside.textContent = "";
      });
    }
    input.addEventListener("change", function () {
      for (var i = 0; i < input.files.length; i++) send(input.files[i]);
      input.value = "";
    });
  }
  for (var g = 0; g < forms.length; g++) {
    var boxes2 = forms[g].querySelectorAll(".files[data-block]");
    for (var h = 0; h < boxes2.length; h++) files(forms[g], boxes2[h]);
    forms[g].addEventListener("submit", function (event) {
      if (sending > 0) {
        event.preventDefault();
        var note = event.currentTarget.querySelector(".send-status");
        if (note) note.textContent = W.wait;
      }
    });
  }
})();
`;
}

/** The script in English, as `/deed-of-gift/sign.js` serves it. */
export const SIGN_SCRIPT = signScript(ENGLISH_WORDS.script);
