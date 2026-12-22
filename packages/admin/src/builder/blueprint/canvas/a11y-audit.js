/**
 * Accessibility checker that runs inside the canvas. Returns a list of
 * issues, each tied to the nearest Blueprint element id so the editor can
 * jump to it. Checks are heuristics; a pass is not a WCAG certification.
 */
(function () {
  "use strict";

  function parse(c) {
    var m = /rgba?\(([^)]+)\)/.exec(c || "");
    if (!m) {
      return null;
    }
    var p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(parseFloat);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function lum(c) {
    var f = function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function ratio(a, b) {
    var l1 = lum(a);
    var l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function blend(top, under) {
    var a = top.a;
    return {
      r: top.r * a + under.r * (1 - a),
      g: top.g * a + under.g * (1 - a),
      b: top.b * a + under.b * (1 - a),
      a: 1,
    };
  }
  /** Solid background behind a node, or null when an image/gradient makes it unknowable. */
  function backgroundOf(node) {
    var layers = [];
    for (var n = node; n && 1 === n.nodeType; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.backgroundImage && "none" !== cs.backgroundImage) {
        return null;
      }
      var c = parse(cs.backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a >= 1) {
          break;
        }
      }
    }
    var out = { r: 255, g: 255, b: 255, a: 1 };
    for (var i = layers.length - 1; i >= 0; i--) {
      out = blend(layers[i], out);
    }
    return out;
  }
  function visible(n) {
    if (!n.getClientRects().length) {
      return false;
    }
    var cs = getComputedStyle(n);
    return "hidden" !== cs.visibility && "0" !== cs.opacity;
  }
  function accName(n) {
    var t = (n.getAttribute("aria-label") || "").trim();
    if (t) {
      return t;
    }
    var lb = n.getAttribute("aria-labelledby");
    if (lb) {
      return lb
        .split(/\s+/)
        .map(function (id) {
          var e = document.getElementById(id);
          return e ? e.textContent : "";
        })
        .join(" ")
        .trim();
    }
    var txt = (n.textContent || "").replace(/\s+/g, " ").trim();
    if (txt) {
      return txt;
    }
    var img = n.querySelector('img[alt]:not([alt=""]), svg[aria-label], [role=img][aria-label]');
    if (img) {
      return img.getAttribute("alt") || img.getAttribute("aria-label");
    }
    return (n.getAttribute("title") || "").trim();
  }
  function owner(n) {
    var e = n.closest("[data-id]");
    return e ? e.getAttribute("data-id") : null;
  }
  function snippet(n) {
    return (n.textContent || n.getAttribute("alt") || n.getAttribute("src") || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50);
  }

  var VAGUE = /^(click here|here|read more|more|learn more|link|this|go|details|continue)$/i;

  window.BPBAudit = function (root, t) {
    var issues = [];
    var add = function (n, level, code, msg) {
      issues.push({ id: owner(n), level: level, code: code, msg: msg, text: snippet(n) });
    };

    // Images.
    root.querySelectorAll("img").forEach(function (img) {
      if (!img.hasAttribute("alt")) {
        add(img, "error", "img-alt", t.imgAlt);
      } else if (
        /\.(jpe?g|png|webp|gif|svg)$/i.test(img.alt.trim()) ||
        /^(image|photo|picture|img)\s*\d*$/i.test(img.alt.trim())
      ) {
        add(img, "warning", "img-alt-bad", t.imgAltBad);
      }
    });

    // Headings: one h1, no skipped levels.
    var hs = root.querySelectorAll("h1,h2,h3,h4,h5,h6");
    var last = 0;
    var h1 = 0;
    var titleH1 = document.querySelector(".entry-title, .page-title");
    hs.forEach(function (h) {
      if (!visible(h)) {
        return;
      }
      var lvl = +h.tagName[1];
      if (1 === lvl) {
        h1++;
      }
      if (last && lvl > last + 1) {
        add(
          h,
          "warning",
          "heading-skip",
          t.headingSkip.replace("%1", "H" + last).replace("%2", "H" + lvl),
        );
      }
      if (!h.textContent.trim()) {
        add(h, "error", "heading-empty", t.headingEmpty);
      }
      last = lvl;
    });
    if (h1 > 1) {
      issues.push({
        id: null,
        level: "warning",
        code: "h1-many",
        msg: t.h1Many.replace("%d", h1),
        text: "",
      });
    } else if (!h1 && !(titleH1 && visible(titleH1) && "H1" === titleH1.tagName) && hs.length) {
      issues.push({ id: null, level: "notice", code: "h1-none", msg: t.h1None, text: "" });
    }

    // Links and buttons need a name; vague link text.
    root.querySelectorAll("a[href], button, [role=button]").forEach(function (n) {
      if (!visible(n) || n.closest("[aria-hidden=true]")) {
        return;
      }
      var name = accName(n);
      if (!name) {
        add(n, "error", "name", "A" === n.tagName ? t.linkName : t.buttonName);
      } else if ("A" === n.tagName && VAGUE.test(name)) {
        add(n, "notice", "vague", t.vague.replace("%s", name));
      }
      if (
        "A" === n.tagName &&
        "_blank" === n.getAttribute("target") &&
        !/noopener|noreferrer/.test(n.getAttribute("rel") || "")
      ) {
        add(n, "notice", "blank", t.blank);
      }
    });

    // Form fields need labels.
    root
      .querySelectorAll(
        "input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea",
      )
      .forEach(function (f) {
        if (!visible(f)) {
          return;
        }
        var labelled =
          (f.id && document.querySelector('label[for="' + CSS.escape(f.id) + '"]')) ||
          f.closest("label") ||
          f.getAttribute("aria-label") ||
          f.getAttribute("aria-labelledby") ||
          f.getAttribute("title");
        if (!labelled) {
          add(f, "error", "label", t.label);
        }
      });

    // Media.
    root.querySelectorAll("video[autoplay]").forEach(function (v) {
      if (!v.muted && !v.hasAttribute("muted")) {
        add(v, "warning", "autoplay", t.autoplay);
      }
    });
    root.querySelectorAll("iframe").forEach(function (f) {
      if (!f.getAttribute("title")) {
        add(f, "warning", "iframe", t.iframe);
      }
    });

    // Text contrast (AA): 4.5:1, or 3:1 for large text.
    var seen = new Set();
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        return n.nodeValue.trim().length > 1 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    var count = 0;
    while (walker.nextNode() && count < 4000) {
      count++;
      var el = walker.currentNode.parentElement;
      if (!el || seen.has(el) || !visible(el)) {
        continue;
      }
      seen.add(el);
      var cs = getComputedStyle(el);
      var fg = parse(cs.color);
      if (
        !fg ||
        cs.webkitTextFillColor === "transparent" ||
        (cs.backgroundClip || "").indexOf("text") >= 0
      ) {
        continue;
      }
      var bg = backgroundOf(el);
      if (!bg) {
        continue;
      }
      if (fg.a < 1) {
        fg = blend(fg, bg);
      }
      var size = parseFloat(cs.fontSize);
      var bold = parseInt(cs.fontWeight, 10) >= 700;
      var large = size >= 24 || (bold && size >= 18.66);
      var r = ratio(fg, bg);
      var need = large ? 3 : 4.5;
      if (r < need) {
        add(
          el,
          r < need - 1 ? "error" : "warning",
          "contrast",
          t.contrast.replace("%1", r.toFixed(2)).replace("%2", need),
        );
      }
    }

    // Collapse duplicates per element.
    var key = {};
    return issues.filter(function (i) {
      var k = i.id + "|" + i.code + "|" + i.msg;
      if (key[k]) {
        return false;
      }
      key[k] = 1;
      return true;
    });
  };
})();
