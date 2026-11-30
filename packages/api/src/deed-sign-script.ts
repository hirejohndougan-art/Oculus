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
 * shown again is drawn again.
 *
 * On a small screen (40em or narrower) it shows the form's steps
 * (`.step`) one at a time, with "Step n of N", Back, and Next (which first
 * asks the browser to check that step's fields); the send button is on the
 * last step, a form shown again opens at the first step with a problem, and
 * a field the browser finds wrong on sending brings its step back. Wider,
 * or without script, the whole form shows.
 *
 * It never reads or sends anything else, adds no network request and runs
 * no code from the page. The typed name stays beside it: without
 * the script, or for anyone who can't draw, the form works as before
 * (WCAG 2.1 AA).
 */
export const SIGN_SCRIPT = `"use strict";
(function () {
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
    canvas.setAttribute("aria-label", "Signature drawing area. Draw your signature here, or type your name below.");
    var clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = "Clear the drawing";
    box.appendChild(canvas);
    box.appendChild(clear);
    var ctx = canvas.getContext("2d");
    var strokes = [], current = null, points = 0;
    // The typed name: needed only while nothing is drawn.
    var typed = document.getElementById("a." + block);
    var needed = typed !== null && typed.required;
    var hint = box.parentNode.querySelector("[data-sign-hint]");
    if (hint) hint.textContent = "Draw your signature above, or type your full name to sign.";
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
      if (strokes.length >= MAX_STROKES || points >= MAX_POINTS) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      current = at(event);
      strokes.push(current);
      points += 1;
    });
    canvas.addEventListener("pointermove", function (event) {
      if (current === null || current.length / 2 >= MAX_STROKE || points >= MAX_POINTS) return;
      var p = at(event);
      var n = current.length;
      if (current[n - 2] === p[0] && current[n - 1] === p[1]) return;
      current.push(p[0], p[1]);
      points += 1;
      draw();
    });
    function end() {
      if (current === null) return;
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
      count.textContent = "Step " + (i + 1) + " of " + parts.length + ": " + (parts[i].getAttribute("data-step-title") || "");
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
      if (i > 0) nav.appendChild(button("Back", i - 1, false));
      if (i < parts.length - 1) nav.appendChild(button("Next", i + 1, true));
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
      if (parts[p].querySelector("[aria-invalid=true]")) {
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
})();
`;
