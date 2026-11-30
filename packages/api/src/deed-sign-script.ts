/**
 * The drawing pad for the deed of gift form (T-067c2a, D-147, D-150): the
 * only script any public page loads, written here and served as it is
 * (`scriptAsset`) from the site's own host at `/deed-of-gift/sign.js`, on
 * the form page only (`script-src 'self'`).
 *
 * For each signature or initials block (`.sign[data-block]`) it adds a
 * drawing area (a canvas; finger, stylus or mouse through pointer events)
 * and a Clear button, and on submit writes what was drawn into the block's
 * hidden `d.<block>` field as `{ kind: "drawn", width, height, strokes }`:
 * whole-number points in a 1000 × 300 box, within D-150's limits (64
 * strokes, 2,000 points a stroke, 10,000 in all; a tap of one point isn't a
 * stroke). It never reads or sends anything else, adds no network request
 * and runs no code from the page. The typed name stays beside it: without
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
    }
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
})();
`;
