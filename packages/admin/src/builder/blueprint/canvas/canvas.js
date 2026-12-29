/*!
 * Blueprint Builder canvas script. Runs inside the editor iframe.
 * Draws selection outlines, handles and drop indicators in an overlay layer
 * so the page layout itself is never touched.
 */
(function () {
  "use strict";

  var root = document.getElementById("bpb-root");
  if (!root || !window.parent || window.parent === window) {
    return;
  }
  var P = window.parent;
  var connected = false;
  function E() {
    return connected ? P.BPBEditor : null;
  }
  var selectedId = null;
  var hoverId = null;
  var navHoverId = null;
  var drop = null;
  var resizing = null;

  var SVG = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    drag: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    columns: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M12 4v16"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    folder:
      '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M10 10v10"/>',
  };
  function icon(n) {
    return (
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      SVG[n] +
      "</svg>"
    );
  }
  function t(k) {
    return (E() && E().i18n && E().i18n[k]) || k;
  }
  function mk(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) {
      e.className = cls;
    }
    if (html) {
      e.innerHTML = html;
    }
    return e;
  }
  function btn(name, label, cls) {
    var b = mk("button", "bpbc-btn " + (cls || ""), icon(name));
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.dataset.act = name;
    return b;
  }

  /* ------------------------------------------------------------------ */
  /* Overlay layer                                                      */
  /* ------------------------------------------------------------------ */

  var layer = mk("div", "bpbc-layer");
  layer.setAttribute("aria-hidden", "false");
  document.body.appendChild(layer);

  function box(kind) {
    var b = mk("div", "bpbc-box bpbc-box--" + kind);
    b.style.display = "none";
    layer.appendChild(b);
    return b;
  }

  // Section box with a centred tab of controls.
  var secBox = box("section");
  var secTab = mk("div", "bpbc-tab bpbc-tab--section");
  secTab.appendChild(btn("plus", "Add section", "is-add"));
  var secDrag = btn("drag", "Drag", "is-drag");
  secDrag.draggable = true;
  secTab.appendChild(secDrag);
  secTab.appendChild(btn("copy", "Duplicate"));
  secTab.appendChild(btn("trash", "Delete"));
  secBox.appendChild(secTab);

  var innerBox = box("inner");
  var innerTab = mk("div", "bpbc-tab bpbc-tab--inner");
  var innerDrag = btn("drag", "Drag", "is-drag");
  innerDrag.draggable = true;
  innerTab.appendChild(innerDrag);
  innerTab.appendChild(btn("copy", "Duplicate"));
  innerTab.appendChild(btn("trash", "Delete"));
  innerBox.appendChild(innerTab);

  var colBox = box("column");
  var colTab = mk("div", "bpbc-tab bpbc-tab--column");
  var colDrag = btn("columns", "Column", "is-drag");
  colDrag.draggable = true;
  colTab.appendChild(colDrag);
  colBox.appendChild(colTab);

  var boxBox = box("box");
  var boxTab = mk("div", "bpbc-tab bpbc-tab--box");
  var boxDrag = btn("drag", "Drag box", "is-drag");
  boxDrag.draggable = true;
  boxTab.appendChild(boxDrag);
  boxTab.appendChild(btn("layout", "Edit box"));
  boxTab.appendChild(btn("copy", "Duplicate"));
  boxTab.appendChild(btn("trash", "Delete"));
  boxBox.appendChild(boxTab);

  var widBox = box("widget");
  var widTab = mk("div", "bpbc-tab bpbc-tab--widget");
  widTab.appendChild(btn("pencil", "Edit"));
  widTab.appendChild(btn("copy", "Duplicate"));
  widTab.appendChild(btn("trash", "Delete"));
  widBox.appendChild(widTab);

  var selBox = box("selected");
  var navBox = box("nav");
  var dropLine = box("drop");
  var dropInside = box("drop-inside");
  var sizeTip = mk("div", "bpbc-size");
  sizeTip.style.display = "none";
  layer.appendChild(sizeTip);

  // Column resize handles (one per gap of the active section).
  var resizeHandles = [];

  function place(b, el) {
    if (!el || !document.body.contains(el)) {
      b.style.display = "none";
      return null;
    }
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) {
      b.style.display = "none";
      return null;
    }
    b.style.display = "block";
    b.style.left = r.left + window.scrollX + "px";
    b.style.top = r.top + window.scrollY + "px";
    b.style.width = r.width + "px";
    b.style.height = r.height + "px";
    return r;
  }

  function byId(id) {
    return id ? root.querySelector('[data-id="' + CSS.escape(id) + '"]') : null;
  }
  function elType(el) {
    if (!el) {
      return "";
    }
    if (el.classList.contains("bpb-widget")) {
      return "widget";
    }
    if (el.classList.contains("bpb-con")) {
      return "box";
    }
    if (el.classList.contains("bpb-column")) {
      return "column";
    }
    if (el.classList.contains("bpb-inner-section")) {
      return "inner";
    }
    if (el.classList.contains("bpb-section")) {
      return "section";
    }
    return "";
  }
  // Elements rendered inside a widget (e.g. Loop Grid items) belong to that widget.
  // Component slots are the exception: their content belongs to the page.
  function nestedOf(t) {
    var n = t && t.closest ? t.closest("[data-bpb-nested], [data-bpb-slot]") : null;
    return n && n.hasAttribute("data-bpb-nested") ? n : null;
  }
  function outer(t) {
    return nestedOf(t) || t;
  }

  function isItemBoxEl(el) {
    var owner = el && el.parentElement ? el.parentElement.closest(".bpb-el") : null;
    return !!owner && owner.classList.contains("bpb-widget");
  }

  function up(el, sel) {
    return el && el.parentElement ? el.parentElement.closest(sel) : null;
  }

  var active = { section: null, inner: null, column: null, widget: null, box: null };

  function refresh() {
    var h = byId(hoverId);
    var a = { section: null, inner: null, column: null, widget: null, box: null };
    if (h) {
      var k = elType(h);
      a.box = "box" === k ? h : up(h, ".bpb-con");
      if ("widget" === k) {
        a.widget = h;
      }
      if ("column" === k) {
        a.column = h;
      }
      if ("inner" === k) {
        a.inner = h;
      }
      if ("section" === k) {
        a.section = h;
      }
      if (!a.column && "section" !== k && "inner" !== k) {
        a.column = up(h, ".bpb-column");
        // A column only shows when the element isn't inside a box within it.
        if (a.column && a.box && a.column.contains(a.box)) {
          a.column = null;
        }
      }
      if (!a.inner) {
        var inn = up(a.column || h, ".bpb-inner-section");
        a.inner = inn;
      }
      if (!a.section) {
        a.section = (a.inner || a.column || h).closest(".bpb-top-section");
      }
    }
    if (drop || resizing) {
      a = resizing ? active : { section: null, inner: null, column: null, widget: null, box: null };
    }
    active = a;
    place(secBox, a.section);
    place(innerBox, a.inner);
    place(colBox, a.column);
    place(widBox, a.widget);
    place(boxBox, a.box);
    // The Box of a tab, accordion item or off-canvas panel (or a component slot) stays with its
    // widget: no drag handle, duplicate or delete on it.
    boxTab.classList.toggle("is-item", isItemBoxEl(a.box));
    // What the page always keeps, or holds something it does (Oculus, T-205d): no delete on it.
    [
      [secTab, a.section],
      [innerTab, a.inner],
      [boxTab, a.box],
      [widTab, a.widget],
    ].forEach(function (p) {
      var id = p[1] && p[1].getAttribute("data-id");
      p[0].classList.toggle("is-kept", !!(id && E() && E().isKept && E().isKept(id)));
    });
    // A widget holding layouts (tabs, accordion, off-canvas) has its titles along the top:
    // its toolbar moves to the bottom corner so it never covers them.
    widTab.classList.toggle("is-bottom", !!(a.widget && a.widget.querySelector(".bpb-el")));
    place(selBox, byId(selectedId));
    selLabel();
    place(navBox, byId(navHoverId));
    placeResizeHandles();
    if (drop) {
      showDrop(drop);
    }
  }

  /* The selected element's custom name (Structure panel › Rename), shown under its outline. */
  function selLabel() {
    var name = selectedId && E() && E().labelOf ? E().labelOf(selectedId) : "";
    if ((selBox.getAttribute("data-label") || "") !== name) {
      selBox.setAttribute("data-label", name || "");
    }
  }

  /* Multiple selection outlines. */
  var multiIds = [];
  var multiBoxes = [];
  function placeMulti() {
    while (multiBoxes.length < multiIds.length) {
      multiBoxes.push(box("multi"));
    }
    multiBoxes.forEach(function (b, i) {
      if (i < multiIds.length) {
        place(b, byId(multiIds[i]));
      } else {
        b.style.display = "none";
      }
    });
  }

  /* "Changed on this device" outlines: elements with their own values for the device being previewed. */
  var markIds = [];
  var markBoxes = [];
  function placeMarks() {
    while (markBoxes.length < markIds.length) {
      markBoxes.push(box("changed"));
    }
    markBoxes.forEach(function (b, i) {
      if (i < markIds.length) {
        place(b, byId(markIds[i]));
      } else {
        b.style.display = "none";
      }
    });
  }

  /* Note markers: a small badge on elements with open notes. */
  var noteMap = {};
  var noteMarks = {};
  function placeNotes() {
    Object.keys(noteMarks).forEach(function (id) {
      if (!noteMap[id]) {
        noteMarks[id].remove();
        delete noteMarks[id];
      }
    });
    Object.keys(noteMap).forEach(function (id) {
      var m = noteMarks[id];
      if (!m) {
        m = mk("button", "bpbc-note");
        m.type = "button";
        m.setAttribute("data-note", id);
        layer.appendChild(m);
        noteMarks[id] = m;
      }
      m.textContent = noteMap[id];
      m.setAttribute("aria-label", t("notes") + ": " + noteMap[id]);
      var el = byId(id);
      var r = el && el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) {
        m.style.display = "none";
        return;
      }
      m.style.display = "flex";
      m.style.left = Math.max(2, r.right + window.scrollX - 12) + "px";
      m.style.top = Math.max(2, r.top + window.scrollY - 10) + "px";
    });
  }
  layer.addEventListener(
    "click",
    function (e) {
      var m = e.target.closest(".bpbc-note");
      if (m && E() && E().openNotes) {
        e.preventDefault();
        e.stopPropagation();
        E().openNotes(m.getAttribute("data-note"));
      }
    },
    true,
  );

  var raf = 0;
  function schedule() {
    if (!raf) {
      raf = requestAnimationFrame(function () {
        raf = 0;
        refresh();
        placeBar();
        placeNotes();
        placeMulti();
        placeMarks();
      });
    }
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  document.addEventListener("load", schedule, true);
  if (window.ResizeObserver) {
    new ResizeObserver(schedule).observe(root);
  }

  /* ------------------------------------------------------------------ */
  /* Column resizing                                                     */
  /* ------------------------------------------------------------------ */

  function placeResizeHandles() {
    var sec = resizing ? resizing.section : active.inner || active.section;
    var cols = sec ? directColumns(sec) : [];
    var needed = Math.max(0, cols.length - 1);
    var stacked =
      cols.length > 1 &&
      Math.abs(cols[0].getBoundingClientRect().top - cols[1].getBoundingClientRect().top) > 2;
    if (stacked) {
      needed = 0;
    }
    while (resizeHandles.length < needed) {
      var hd = mk("div", "bpbc-resize");
      hd.setAttribute("role", "separator");
      hd.setAttribute("aria-orientation", "vertical");
      hd.title = "Drag to resize columns";
      hd.addEventListener("mousedown", startResize);
      layer.appendChild(hd);
      resizeHandles.push(hd);
    }
    resizeHandles.forEach(function (hd, i) {
      if (i >= needed) {
        hd.style.display = "none";
        return;
      }
      var r = cols[i].getBoundingClientRect();
      hd.style.display = "block";
      hd.style.left = r.right + window.scrollX - 5 + "px";
      hd.style.top = r.top + window.scrollY + "px";
      hd.style.height = r.height + "px";
      hd.dataset.index = i;
      hd._section = sec;
    });
  }

  function directColumns(sec) {
    var c = sec.querySelector(":scope > .bpb-container");
    return c
      ? Array.prototype.filter.call(c.children, function (n) {
          return n.classList.contains("bpb-column");
        })
      : [];
  }

  function startResize(e) {
    e.preventDefault();
    e.stopPropagation();
    var hd = e.currentTarget;
    var sec = hd._section;
    var cols = directColumns(sec);
    var i = +hd.dataset.index;
    var a = cols[i];
    var b = cols[i + 1];
    var container = sec.querySelector(":scope > .bpb-container");
    var cw = container.getBoundingClientRect().width;
    var wa = (a.getBoundingClientRect().width / cw) * 100;
    var wb = (b.getBoundingClientRect().width / cw) * 100;
    resizing = { section: sec, a: a, b: b, x: e.clientX, cw: cw, wa: wa, wb: wb, na: wa, nb: wb };
    document.body.classList.add("bpbc-resizing");
  }

  var dragWidths = [];
  function clearDragWidths(list) {
    (list || dragWidths).forEach(function (c) {
      ["width", "flex-basis", "max-width"].forEach(function (p) {
        c.style.removeProperty(p);
      });
    });
    if (!list) {
      dragWidths = [];
    }
  }

  document.addEventListener("mousemove", function (e) {
    if (!resizing) {
      return;
    }
    var d = ((e.clientX - resizing.x) / resizing.cw) * 100;
    var total = resizing.wa + resizing.wb;
    var na = Math.min(total - 5, Math.max(5, resizing.wa + d));
    na = Math.round(na * 10) / 10;
    var nb = Math.round((total - na) * 10) / 10;
    resizing.na = na;
    resizing.nb = nb;
    [
      [resizing.a, na],
      [resizing.b, nb],
    ].forEach(function (p) {
      p[0].style.setProperty("width", p[1] + "%", "important");
      p[0].style.setProperty("flex-basis", p[1] + "%", "important");
      p[0].style.setProperty("max-width", p[1] + "%", "important");
    });
    sizeTip.style.display = "block";
    sizeTip.textContent = na + "% | " + nb + "%";
    sizeTip.style.left = e.clientX + window.scrollX + 12 + "px";
    sizeTip.style.top = e.clientY + window.scrollY + 12 + "px";
    schedule();
  });
  document.addEventListener("mouseup", function () {
    if (!resizing) {
      return;
    }
    var r = resizing;
    resizing = null;
    sizeTip.style.display = "none";
    document.body.classList.remove("bpbc-resizing");
    if (r.na !== r.wa && E()) {
      // The widths set while dragging stay until the editor's update arrives, then go.
      dragWidths = [r.a, r.b];
      E().resizeColumns(r.a.dataset.id, r.b.dataset.id, r.na, r.nb);
    } else {
      clearDragWidths([r.a, r.b]);
    }
  });

  /* ------------------------------------------------------------------ */
  /* Hover / click / context menu                                        */
  /* ------------------------------------------------------------------ */

  root.addEventListener("mouseover", function (e) {
    if (drop || resizing) {
      return;
    }
    var el = outer(e.target).closest(".bpb-el");
    var id = el ? el.dataset.id : null;
    if (id !== hoverId) {
      hoverId = id;
      schedule();
    }
  });
  document.addEventListener("mouseleave", function () {
    hoverId = null;
    schedule();
  });

  root.addEventListener(
    "click",
    function (e) {
      if (e.target.closest(".bpbc-here")) {
        return;
      }
      var link = e.target.closest("a, button, input[type=submit]");
      if (link) {
        e.preventDefault();
        if (link.classList.contains("bpb-template-edit")) {
          e.stopPropagation();
          window.open(link.href, "_blank", "noopener");
          return;
        }
      }
      if (editing && editing.target.contains(e.target)) {
        return;
      }
      var el = outer(e.target).closest(".bpb-el");
      if (el && E()) {
        var add = e.ctrlKey || e.metaKey || e.shiftKey;
        // A second click on selected text starts typing in it.
        if (
          !add &&
          1 === e.detail &&
          el.dataset.id === selectedId &&
          !multiIds.length &&
          inlineSpec(el)
        ) {
          var found = inlineSpec(el);
          if (found.target.contains(e.target) && startEdit(el.dataset.id, e.clientX, e.clientY)) {
            return;
          }
        }
        // Clicking padding of a column/section selects the widget-level element under the pointer.
        // Ctrl/Cmd/Shift+click adds to (or removes from) a multiple selection.
        E().select(el.dataset.id, add);
      }
    },
    true,
  );
  root.addEventListener(
    "submit",
    function (e) {
      e.preventDefault();
    },
    true,
  );
  // Links and forms outside the page content (theme header and footer) must not
  // navigate the canvas away from the page being edited.
  document.addEventListener(
    "click",
    function (e) {
      var t = e.target;
      if (!t || !t.closest || t.closest(".bpbc-layer, .bpbc-loc-pop")) {
        return;
      }
      if (t.closest("a, button, input[type=submit]")) {
        e.preventDefault();
      }
    },
    true,
  );
  document.addEventListener(
    "submit",
    function (e) {
      e.preventDefault();
    },
    true,
  );

  document.addEventListener("mousedown", function () {
    if (E()) {
      E().closeMenus();
    }
  });

  root.addEventListener("contextmenu", function (e) {
    if (watching()) {
      return;
    }
    var el = outer(e.target).closest(".bpb-el");
    if (el && E()) {
      e.preventDefault();
      E().contextMenu(el.dataset.id, e.clientX, e.clientY);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (E()) {
      E().key(e);
    }
  });

  // Toolbar buttons.
  layer.addEventListener("click", function (e) {
    var b = e.target.closest(".bpbc-btn");
    if (!b || !E()) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    var tab = b.closest(".bpbc-tab");
    var target = null;
    if (tab === secTab) {
      target = active.section;
    } else if (tab === innerTab) {
      target = active.inner;
    } else if (tab === colTab) {
      target = active.column;
    } else if (tab === widTab) {
      target = active.widget;
    } else if (tab === boxTab) {
      target = active.box;
    }
    if (!target) {
      return;
    }
    var id = target.dataset.id;
    var act = b.dataset.act;
    if ("plus" === act) {
      var tops = topSections();
      openPicker(tops.indexOf(target), target);
    } else if ("copy" === act) {
      E().duplicate(id);
    } else if ("trash" === act) {
      E().remove(id);
    } else {
      E().select(id);
    }
  });

  function topSections() {
    return Array.prototype.filter.call(root.children, function (n) {
      return n.classList.contains("bpb-el");
    });
  }

  /* ------------------------------------------------------------------ */
  /* Add-section area and structure picker                               */
  /* ------------------------------------------------------------------ */

  var addArea = mk("div", "bpbc-add");
  addArea.innerHTML =
    '<div class="bpbc-add__inner"><div class="bpbc-add__btns"><button type="button" class="bpbc-add__btn" data-add="1">' +
    icon("plus") +
    '<span></span></button><button type="button" class="bpbc-add__btn is-secondary" data-add-box="1">' +
    icon("layout") +
    '<span></span></button><button type="button" class="bpbc-add__btn is-tertiary" data-library="1">' +
    icon("folder") +
    '<span></span></button></div><p class="bpbc-add__hint"></p></div>';
  root.parentNode.insertBefore(addArea, root.nextSibling);

  var picker = mk("div", "bpbc-picker");
  picker.setAttribute("role", "dialog");
  picker.style.display = "none";
  var pickerIndex = 0;
  // Set while the picker is open for a section dragged onto the page; holds the drop target.
  var pickerDrop = null;

  function buildPicker() {
    var presets = (E() && E().presets) || [[100]];
    var lib = pickerDrop
      ? ""
      : '<button type="button" class="bpbc-picker__lib" data-picker-library="1">' +
        icon("folder") +
        " " +
        t("library") +
        "</button>";
    var html =
      '<div class="bpbc-picker__head"><strong>' +
      t("structure") +
      "</strong><span>" +
      lib +
      '<button type="button" class="bpbc-btn" data-close="1" aria-label="Close">' +
      icon("close") +
      '</button></span></div><div class="bpbc-picker__grid">';
    presets.forEach(function (p, i) {
      html +=
        '<button type="button" class="bpbc-preset" data-preset="' +
        i +
        '" aria-label="' +
        p.map(Math.round).join(" / ") +
        '">';
      p.forEach(function (w) {
        html += '<i data-w="' + Number(w) + '"></i>';
      });
      html += "</button>";
    });
    picker.innerHTML = html + "</div>";
    Array.prototype.forEach.call(picker.querySelectorAll("[data-w]"), function (n) {
      n.style.flexBasis = n.getAttribute("data-w") + "%";
    });
  }

  /**
   * "Add something here" (Oculus, S-2970): one after each part of the page,
   * in the page's own flow, so it never covers anything.
   */
  function placeHere() {
    Array.prototype.forEach.call(document.querySelectorAll(".bpbc-here"), function (n) {
      n.parentNode.removeChild(n);
    });
    var after = E() && E().addPlaces ? E().addPlaces() : null;
    addArea.hidden = !!after;
    if (!after || after.none) {
      schedule();
      return;
    }
    (after.length ? after : [""]).forEach(function (id) {
      var part = id ? byId(id) : null;
      if (id && !part) {
        return;
      }
      var here = mk("div", "bpbc-here", '<button type="button">' + icon("plus") + "<span></span></button>");
      here.querySelector("span").textContent = t("addHere");
      here.firstChild.addEventListener("click", function () {
        E().addAfter(id);
      });
      if (part) {
        part.parentNode.insertBefore(here, part.nextSibling);
      } else {
        root.appendChild(here);
      }
    });
    schedule();
  }

  function openPicker(index, anchor) {
    buildPicker();
    pickerIndex = index < 0 ? topSections().length : index;
    if (anchor) {
      anchor.parentNode.insertBefore(picker, anchor);
    } else {
      addArea.insertBefore(picker, addArea.firstChild);
    }
    picker.style.display = "block";
    picker.scrollIntoView({ block: "nearest", behavior: "smooth" });
    schedule();
  }
  function closePicker() {
    picker.style.display = "none";
    if (picker.parentNode) {
      picker.parentNode.removeChild(picker);
    }
    picker.style.position = "";
    picker.style.left = "";
    picker.style.top = "";
    picker.style.margin = "";
    picker.style.width = "";
    pickerDrop = null;
    schedule();
  }
  // A section dragged onto the page: the same picker, floating where it was dropped.
  function openDropPicker(d, x, y) {
    buildPicker();
    pickerDrop = d;
    // Fixed boxes shrink to their content, so give it the same width as the picker in the body.
    var w = Math.min(560, window.innerWidth - 16);
    picker.style.position = "fixed";
    picker.style.margin = "0";
    picker.style.width = w + "px";
    picker.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
    picker.style.top = Math.max(8, Math.min(y, window.innerHeight - 280)) + "px";
    document.body.appendChild(picker);
    picker.style.display = "block";
    schedule();
  }

  addArea.addEventListener("click", function (e) {
    if (e.target.closest("[data-add]")) {
      openPicker(-1, null);
    } else if (e.target.closest("[data-add-box]") && E()) {
      E().dropNew("container", null, "end");
    } else if (e.target.closest("[data-library]") && E()) {
      E().openLibrary(-1);
    }
  });
  picker.addEventListener(
    "click",
    function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.target.closest("[data-close]")) {
        closePicker();
        return;
      }
      if (e.target.closest("[data-picker-library]") && E()) {
        var at = pickerIndex;
        closePicker();
        E().openLibrary(at);
        return;
      }
      var p = e.target.closest("[data-preset]");
      if (p && E()) {
        var widths = E().presets[+p.dataset.preset];
        var idx = pickerIndex;
        var drop = pickerDrop;
        closePicker();
        if (drop) {
          E().insertSection(drop.topId, drop.where, widths);
        } else {
          E().addSection(idx, widths);
        }
      }
    },
    true,
  );

  /* ------------------------------------------------------------------ */
  /* Drag and drop                                                       */
  /* ------------------------------------------------------------------ */

  function dragInfo() {
    return P.BPB_DRAG || window.BPB_DRAG || null;
  }

  // The page as a visitor sees it (Oculus, S-2970): only looked at.
  function watching() {
    return document.documentElement.classList.contains("bpbc-visitor");
  }

  function startMove(kind, el, e) {
    if (!el) {
      return;
    }
    window.BPB_DRAG = P.BPB_DRAG = { kind: "move", elType: kind, id: el.dataset.id };
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", "bpb:" + el.dataset.id);
      e.dataTransfer.setDragImage(el, 10, 10);
    } catch (err) {}
    document.body.classList.add("bpbc-dragging");
  }
  secDrag.addEventListener("dragstart", function (e) {
    startMove("section", active.section, e);
  });
  boxDrag.addEventListener("dragstart", function (e) {
    if (isItemBoxEl(active.box)) {
      e.preventDefault();
      return;
    }
    startMove("widget", active.box, e);
  });
  innerDrag.addEventListener("dragstart", function (e) {
    startMove("widget", active.inner, e);
  });
  colDrag.addEventListener("dragstart", function (e) {
    startMove("column", active.column, e);
  });
  root.addEventListener("dragstart", function (e) {
    if (watching()) {
      e.preventDefault();
      return;
    }
    if (
      editing &&
      e.target &&
      (e.target === editing.target || editing.target.contains(e.target) || e.target.nodeType === 3)
    ) {
      return; // Dragging selected text while typing.
    }
    var w = e.target.closest ? outer(e.target).closest(".bpb-widget") : null;
    if (w) {
      e.stopPropagation();
      startMove("widget", w, e);
    }
  });

  function isTop(el) {
    return el && el.parentElement === root;
  }

  // Flex boxes laid out in a row take drops on the left/right instead of above/below.
  function rowParent(el) {
    var p = el && el.parentElement;
    if (!p || !p.classList.contains("bpb-con__inner")) {
      return false;
    }
    var cs = window.getComputedStyle(p);
    return (
      "grid" === cs.display || ("flex" === cs.display && 0 === cs.flexDirection.indexOf("row"))
    );
  }

  // Ancestor boxes of el, outermost first.
  function boxChain(el) {
    var out = [];
    var a = el.parentElement ? el.parentElement.closest(".bpb-con") : null;
    while (a && root.contains(a)) {
      out.unshift(a);
      a = a.parentElement ? a.parentElement.closest(".bpb-con") : null;
    }
    return out;
  }

  function edgeStrip(el, x, y, moving) {
    var STRIP = 7;
    var chain = boxChain(el);
    var prev = { start: null, end: null };
    var off = { start: 0, end: 0 };
    for (var i = 0; i < chain.length; i++) {
      var a = chain[i];
      var r = a.getBoundingClientRect();
      var row = rowParent(a);
      var pos = row ? x : y;
      var lo = row ? r.left : r.top;
      var hi = row ? r.right : r.bottom;
      ["start", "end"].forEach(function (side) {
        var edge = "start" === side ? lo : hi;
        off[side] = null !== prev[side] && Math.abs(edge - prev[side]) < 2 ? off[side] + STRIP : 0;
        prev[side] = edge;
      });
      var ds = pos - lo;
      var de = hi - pos;
      var side = ds <= de ? "start" : "end";
      var dist = "start" === side ? ds : de;
      if (
        dist >= off[side] &&
        dist < off[side] + STRIP &&
        !(moving && (moving === a || moving.contains(a)))
      ) {
        return {
          id: a.dataset.id,
          el: a,
          where: "start" === side ? "before" : "after",
          kind: "box",
          axis: row ? "x" : "y",
        };
      }
    }
    return null;
  }

  var altHeld = false;

  function targetFor(info, x, y) {
    var under = document.elementFromPoint(x, y);
    if (!under) {
      return null;
    }
    if (under.closest(".bpbc-add")) {
      return { id: null, where: "end" };
    }
    if (!root.contains(under)) {
      return null;
    }
    under = outer(under);
    var moving = "move" === info.kind ? byId(info.id) : null;
    var kind = "new" === info.kind ? ("section" === info.type ? "section" : "widget") : info.elType;
    var el;
    if ("section" === kind) {
      el = under.closest(".bpb-el");
      while (el && !isTop(el)) {
        el = el.parentElement.closest(".bpb-el");
      }
    } else if ("column" === kind) {
      el = under.closest(".bpb-column");
    } else {
      el = under.closest(
        ".bpb-widget, .bpb-inner-section, .bpb-con, .bpb-column, .bpb-top-section",
      );
    }
    if (!el || (moving && (moving === el || moving.contains(el)))) {
      return null;
    }
    var r = el.getBoundingClientRect();
    var where;
    var axis = "y";
    var k = elType(el);
    var isBoxDrag =
      ("new" === info.kind && "container" === info.type) ||
      (moving && moving.classList.contains("bpb-con"));
    if (isBoxDrag && !altHeld) {
      // The nearest Box under the pointer that sits inside another Box.
      var nest = under.closest(".bpb-con");
      while (
        nest &&
        !(nest.parentElement && nest.parentElement.classList.contains("bpb-con__inner"))
      ) {
        nest = nest.parentElement ? nest.parentElement.closest(".bpb-con") : null;
      }
      if (nest && !(moving && (moving === nest || moving.contains(nest)))) {
        var nr = nest.getBoundingClientRect();
        var nrow = rowParent(nest);
        var pos = nrow ? x : y;
        var lo = nrow ? nr.left : nr.top;
        var size = nrow ? nr.width : nr.height;
        // Near its outer edge (in the outer Box's direction) the new Box slides in
        // beside it; everywhere else on it the new Box goes inside, as usual.
        var zone = Math.min(nrow ? 50 : 16, size / 5);
        if (pos < lo + zone || pos > lo + size - zone) {
          return {
            id: nest.dataset.id,
            el: nest,
            where: pos < lo + size / 2 ? "before" : "after",
            kind: "box",
            axis: nrow ? "x" : "y",
          };
        }
        if (el === nest) {
          return { id: nest.dataset.id, el: nest, where: "inside", kind: "box", axis: "y" };
        }
      }
    }
    if ("section" !== kind && "column" !== kind) {
      // Boxes nested edge to edge leave no padding to aim at. Thin strips along the
      // edge pick each level in turn, outermost first, so a box can go beside a box
      // that already sits inside another box.
      var hit = edgeStrip(el, x, y, moving);
      if (hit) {
        return hit;
      }
    }
    if ("column" === kind) {
      // Columns only move inside sections of the same nesting level.
      if (moving && !!moving.closest(".bpb-inner-section") !== !!el.closest(".bpb-inner-section")) {
        return null;
      }
      axis = "x";
      where = x < r.left + r.width / 2 ? "before" : "after";
    } else if ("column" === k) {
      where = "inside";
    } else if ("box" === k && "section" !== kind) {
      // Near the edge: next to the box. Elsewhere: into it.
      var row = rowParent(el);
      // Wider bands for an empty box (nothing else to aim at) and in rows, so a new box can
      // be dropped beside it instead of always landing inside the one before.
      var empty = el.classList.contains("bpb-con--empty");
      var band = Math.min(empty ? 24 : 32, (row ? r.width : r.height) / (empty || !row ? 3 : 4));
      if (row && (x < r.left + band || x > r.right - band)) {
        axis = "x";
        where = x < r.left + band ? "before" : "after";
      } else if (!row && (y < r.top + band || y > r.bottom - band)) {
        where = y < r.top + band ? "before" : "after";
      } else {
        where = "inside";
      }
    } else if (rowParent(el)) {
      axis = "x";
      where = x < r.left + r.width / 2 ? "before" : "after";
    } else {
      where = y < r.top + r.height / 2 ? "before" : "after";
    }
    return { id: el.dataset.id, el: el, where: where, kind: k, axis: axis };
  }

  function showDrop(d) {
    dropLine.style.display = "none";
    dropInside.style.display = "none";
    if (!d || !d.el) {
      if (d && "end" === d.where) {
        dropInside.setAttribute("data-label", "");
        place(dropInside, addArea);
      }
      return;
    }
    if ("inside" === d.where) {
      place(dropInside, d.el);
      dropInside.setAttribute("data-label", t("dropInside"));
      return;
    }
    var r = d.el.getBoundingClientRect();
    // Dragging a Box: a thick bar with a label so the landing spot is easy to see.
    var info = dragInfo();
    var big =
      !!info &&
      (("new" === info.kind && "container" === info.type) ||
        ("move" === info.kind && byId(info.id) && byId(info.id).classList.contains("bpb-con")));
    var th = big ? 12 : 4;
    dropLine.style.display = "block";
    var arrow;
    if ("x" === d.axis) {
      dropLine.className = "bpbc-box bpbc-box--drop is-vertical" + (big ? " is-big" : "");
      dropLine.style.left =
        ("before" === d.where ? r.left : r.right) + window.scrollX - th / 2 + "px";
      dropLine.style.top = r.top + window.scrollY + "px";
      dropLine.style.width = th + "px";
      dropLine.style.height = Math.max(r.height, big ? 60 : 0) + "px";
      arrow = "before" === d.where ? "←" : "→";
      dropLine.setAttribute("data-side", "before" === d.where ? "before" : "after");
    } else {
      dropLine.className = "bpbc-box bpbc-box--drop" + (big ? " is-big" : "");
      dropLine.style.left = r.left + window.scrollX + "px";
      dropLine.style.top =
        ("before" === d.where ? r.top : r.bottom) + window.scrollY - th / 2 + "px";
      dropLine.style.width = r.width + "px";
      dropLine.style.height = th + "px";
      arrow = "before" === d.where ? "↑" : "↓";
      dropLine.removeAttribute("data-side");
    }
    dropLine.setAttribute("data-label", big ? arrow + " " + t("boxGoesHere") : "");
  }

  // Holding a dragged element over a tab or item title shows that item, so it can be dropped into it.
  var titleHover = null;
  function dragOverTitle(x, y) {
    var u = document.elementFromPoint(x, y);
    var title =
      u && u.closest
        ? u.closest(".bpb-tabs__tab, .bpb-tabs__acc-title, .bpb-accordion__summary")
        : null;
    var panel = title
      ? title.hasAttribute("aria-controls")
        ? document.getElementById(title.getAttribute("aria-controls"))
        : title.parentElement
      : null;
    var key = panel && panel.getAttribute("data-bpb-item");
    if (!key || !root.contains(title) || nestedOf(title)) {
      titleHover = null;
      return;
    }
    if (!titleHover || titleHover.title !== title) {
      titleHover = { title: title, at: Date.now() };
    } else if (!titleHover.done && Date.now() - titleHover.at > 450) {
      titleHover.done = true;
      showItem(title.closest(".bpb-widget"), key);
      schedule();
    }
  }

  document.addEventListener("dragover", function (e) {
    var info = dragInfo();
    if (!info) {
      return;
    }
    dragOverTitle(e.clientX, e.clientY);
    altHeld = !!e.altKey;
    var d = targetFor(info, e.clientX, e.clientY);
    if (!d) {
      drop = null;
      showDrop(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move" === info.kind ? "move" : "copy";
    drop = d;
    hoverId = null;
    schedule();
  });
  document.addEventListener("dragleave", function (e) {
    if (!e.relatedTarget) {
      drop = null;
      showDrop(null);
      schedule();
    }
  });
  document.addEventListener("drop", function (e) {
    var info = dragInfo();
    var d = drop;
    endDrag();
    if (!info || !d || !E()) {
      return;
    }
    e.preventDefault();
    if ("new" === info.kind && "section" === info.type) {
      // Top-level sections go before/after another section, or at the end of the page.
      // Choose the column layout first; the picker places the section when a layout is picked.
      var top = d.id ? byId(d.id) : null;
      while (top && top.parentNode !== root) {
        top = top.parentNode;
      }
      if (d.id && !top) {
        return;
      }
      openDropPicker(
        {
          id: d.id || null,
          topId: top ? top.dataset.id : null,
          where: "inside" === d.where ? "after" : d.where,
        },
        e.clientX,
        e.clientY,
      );
    } else if ("new" === info.kind) {
      E().dropNew(info.type, d.id, d.where);
    } else if (d.id) {
      E().moveElement(info.id, d.id, d.where);
    } else if ("end" === d.where) {
      var tops = topSections();
      if (tops.length) {
        E().moveElement(info.id, tops[tops.length - 1].dataset.id, "after");
      }
    }
  });
  function endDrag() {
    drop = null;
    window.BPB_DRAG = null;
    if (P.BPB_DRAG && "move" === P.BPB_DRAG.kind) {
      P.BPB_DRAG = null;
    }
    document.body.classList.remove("bpbc-dragging");
    showDrop(null);
    schedule();
  }
  document.addEventListener("dragend", endDrag);

  /* ------------------------------------------------------------------ */
  /* Inline text editing                                                 */
  /* ------------------------------------------------------------------ */

  // Widgets whose text can be typed on the canvas: the setting it goes to,
  // where the text sits in the markup, and what may be typed.
  //   lines: plain text, Enter starts a new line;  line: plain text, one line;
  //   html:  formatted text (bold, italic, links).
  var INLINE = {
    heading: { field: "title", target: ".bpb-heading", link: true, mode: "lines" },
    button: { field: "text", target: ".bpb-button__text", mode: "line" },
    "text-editor": { field: "editor", target: ".bpb-text", mode: "html" },
  };
  var editing = null;
  var editSession = 0;
  var SYNC_MS = 250;

  function inlineSpec(el) {
    var spec =
      el && el.classList.contains("bpb-widget") && !nestedOf(el.parentElement)
        ? INLINE[el.getAttribute("data-widget")]
        : null;
    if (!spec) {
      return null;
    }
    var target = el.querySelector(spec.target);
    if (target && spec.link && target.querySelector(":scope > a") && 1 === target.children.length) {
      target = target.querySelector(":scope > a");
    }
    return target ? { spec: spec, target: target } : null;
  }

  /** Plain text of an edited element: line breaks from <br> and blocks, nothing else. */
  function plainText(node) {
    var out = "";
    (function walk(n) {
      Array.prototype.forEach.call(n.childNodes, function (c) {
        if (3 === c.nodeType) {
          out += c.nodeValue;
        } else if ("BR" === c.nodeName) {
          out += "\n";
        } else if (1 === c.nodeType) {
          if (/^(DIV|P|LI)$/.test(c.nodeName) && out && "\n" !== out.slice(-1)) {
            out += "\n";
          }
          walk(c);
        }
      });
    })(node);
    return out.replace(/ /g, " ").replace(/\n+$/, "");
  }

  var KEEP_TAGS =
    /^(P|BR|STRONG|B|EM|I|U|S|DEL|A|UL|OL|LI|H2|H3|H4|H5|H6|BLOCKQUOTE|CODE|SUB|SUP)$/;
  var DROP_TAGS =
    /^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH|NOSCRIPT|FORM|INPUT|BUTTON|SELECT|TEXTAREA)$/;
  /** Formatted text with only simple tags and safe links left (the server sanitizes again on save). */
  function cleanHtml(container) {
    (function walk(n) {
      Array.prototype.slice.call(n.childNodes).forEach(function (c) {
        if (8 === c.nodeType) {
          c.remove();
          return;
        }
        if (1 !== c.nodeType) {
          return;
        }
        walk(c);
        if (DROP_TAGS.test(c.nodeName)) {
          c.remove();
          return;
        }
        var swap = { DIV: "p", B: "strong", I: "em" }[c.nodeName];
        if (swap) {
          var p = document.createElement(swap);
          while (c.firstChild) {
            p.appendChild(c.firstChild);
          }
          c.replaceWith(p);
          return;
        }
        if (!KEEP_TAGS.test(c.nodeName)) {
          c.replaceWith.apply(c, Array.prototype.slice.call(c.childNodes));
          return;
        }
        Array.prototype.slice.call(c.attributes).forEach(function (a) {
          var keep = "A" === c.nodeName && /^(href|target|rel)$/.test(a.name);
          if (keep && "href" === a.name && /^\s*(javascript|data|vbscript):/i.test(a.value)) {
            keep = false;
          }
          if (!keep) {
            c.removeAttribute(a.name);
          }
        });
      });
    })(container);
    return container.innerHTML.replace(/(<br\s*\/?>\s*)+(<\/p>)/g, "$2").trim();
  }

  function valueOf(ed) {
    if ("html" === ed.spec.mode) {
      var copy = ed.target.cloneNode(true);
      return cleanHtml(copy);
    }
    var v = plainText(ed.target);
    return "line" === ed.spec.mode ? v.replace(/\s*\n\s*/g, " ") : v;
  }

  function sync(final) {
    if (!editing) {
      return;
    }
    clearTimeout(editing.timer);
    editing.timer = 0;
    var v = valueOf(editing);
    if (v !== editing.sent && E() && E().inlineInput) {
      editing.sent = v;
      E().inlineInput(editing.id, editing.spec.field, v, editing.session);
    }
    if (final && E() && E().inlineEnd) {
      E().inlineEnd(editing.id, editing.session);
    }
  }

  /* The small formatting bar shown over formatted text while typing. */
  var fmtBar = mk("div", "bpbc-fmt");
  fmtBar.setAttribute("role", "toolbar");
  fmtBar.style.display = "none";
  fmtBar.innerHTML =
    '<button type="button" data-fmt="bold"><b>B</b></button><button type="button" data-fmt="italic"><i>I</i></button><button type="button" data-fmt="link"></button><button type="button" data-fmt="clear">T<sub>x</sub></button>' +
    '<span class="bpbc-fmt__link"><input type="url" class="bpbc-fmt__url" placeholder="https://"><button type="button" data-fmt="apply"></button></span>';
  fmtBar.querySelector('[data-fmt="link"]').innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>';
  layer.appendChild(fmtBar);
  var savedRange = null;

  function labelBar() {
    var names = {
      bold: "fmtBold",
      italic: "fmtItalic",
      link: "fmtLink",
      clear: "fmtClear",
      apply: "fmtApply",
    };
    fmtBar.setAttribute("aria-label", t("fmtBar"));
    Object.keys(names).forEach(function (k) {
      var b = fmtBar.querySelector('[data-fmt="' + k + '"]');
      b.title = t(names[k]);
      b.setAttribute("aria-label", t(names[k]));
    });
    fmtBar.querySelector('[data-fmt="apply"]').textContent = t("fmtApply");
    fmtBar.querySelector(".bpbc-fmt__url").setAttribute("aria-label", t("fmtUrl"));
  }

  function placeBar() {
    if (!editing || "html" !== editing.spec.mode) {
      fmtBar.style.display = "none";
      return;
    }
    var r = editing.target.getBoundingClientRect();
    fmtBar.style.display = "flex";
    var h = fmtBar.offsetHeight || 30;
    var top = r.top + window.scrollY - h - 6;
    if (r.top - h - 6 < 0) {
      top = r.bottom + window.scrollY + 6;
    }
    fmtBar.style.top = Math.max(window.scrollY + 2, top) + "px";
    fmtBar.style.left =
      Math.max(
        2,
        Math.min(
          r.left + window.scrollX,
          window.scrollX + window.innerWidth - fmtBar.offsetWidth - 4,
        ),
      ) + "px";
  }

  function restoreRange() {
    if (savedRange) {
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
  }

  fmtBar.addEventListener("mousedown", function (e) {
    // Keep the text selection: only the address box takes focus.
    if (!e.target.closest(".bpbc-fmt__url")) {
      e.preventDefault();
    }
  });
  fmtBar.addEventListener("click", function (e) {
    var b = e.target.closest("[data-fmt]");
    if (!b || !editing) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    var f = b.getAttribute("data-fmt");
    var url = fmtBar.querySelector(".bpbc-fmt__url");
    if ("link" === f) {
      var sel = window.getSelection();
      savedRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      var a =
        savedRange && savedRange.startContainer.parentElement
          ? savedRange.startContainer.parentElement.closest("a")
          : null;
      url.value = a ? a.getAttribute("href") || "" : "";
      fmtBar.classList.add("is-link");
      url.focus();
      return;
    }
    if ("apply" === f) {
      applyLink();
      return;
    }
    editing.target.focus();
    if ("clear" === f) {
      document.execCommand("removeFormat");
      document.execCommand("unlink");
    } else {
      document.execCommand(f);
    }
    queueSync();
  });
  function applyLink() {
    var url = fmtBar.querySelector(".bpbc-fmt__url");
    var v = url.value.trim();
    fmtBar.classList.remove("is-link");
    if (!editing) {
      return;
    }
    editing.target.focus();
    restoreRange();
    if (!v) {
      document.execCommand("unlink");
    } else if (!/^\s*(javascript|data|vbscript):/i.test(v)) {
      document.execCommand("createLink", false, v);
    }
    savedRange = null;
    queueSync();
  }
  fmtBar.querySelector(".bpbc-fmt__url").addEventListener("keydown", function (e) {
    e.stopPropagation();
    if ("Enter" === e.key) {
      e.preventDefault();
      applyLink();
    } else if ("Escape" === e.key) {
      e.preventDefault();
      fmtBar.classList.remove("is-link");
      if (editing) {
        editing.target.focus();
        restoreRange();
      }
    }
  });

  function queueSync() {
    if (editing) {
      clearTimeout(editing.timer);
      editing.timer = setTimeout(sync, SYNC_MS);
      schedule();
    }
  }

  function onEditKey(e) {
    if (!editing) {
      return;
    }
    if ("Escape" === e.key) {
      e.preventDefault();
      e.stopPropagation();
      endEdit();
      return;
    }
    if ("Enter" === e.key && "line" === editing.spec.mode) {
      e.preventDefault();
      return;
    }
    if ("Enter" === e.key && "lines" === editing.spec.mode) {
      // One line break, never a new block.
      e.preventDefault();
      document.execCommand("insertLineBreak");
      queueSync();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && "html" !== editing.spec.mode && /^[biu]$/i.test(e.key)) {
      e.preventDefault(); // No bold or italic in plain text.
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      sync(); // Save shortcuts get the latest text.
    }
  }

  function onEditPaste(e) {
    if (!editing) {
      return;
    }
    var cd = e.clipboardData || window.clipboardData;
    if (!cd) {
      return;
    }
    e.preventDefault();
    var text = cd.getData("text/plain") || "";
    if ("html" === editing.spec.mode) {
      var html = cd.getData("text/html");
      if (html) {
        // Parsed in an inert document: nothing in it runs or loads.
        var doc = new window.DOMParser().parseFromString(html, "text/html");
        document.execCommand("insertHTML", false, cleanHtml(doc.body));
      } else {
        document.execCommand("insertText", false, text);
      }
    } else {
      document.execCommand(
        "insertText",
        false,
        "line" === editing.spec.mode
          ? text.replace(/\s*[\r\n]+\s*/g, " ")
          : text.replace(/\r\n?/g, "\n"),
      );
    }
    queueSync();
  }

  function onEditBlur(e) {
    var to = e.relatedTarget;
    if (editing && !(to && (fmtBar.contains(to) || editing.target.contains(to)))) {
      // Focus moved to the editor panel or elsewhere: typing is over.
      setTimeout(function () {
        if (
          editing &&
          (!document.hasFocus() ||
            (document.activeElement !== editing.target && !fmtBar.contains(document.activeElement)))
        ) {
          endEdit();
        }
      }, 0);
    }
  }

  function caretAt(x, y, target) {
    var range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      var pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
      }
    }
    var sel = window.getSelection();
    if (!range || !target.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(target);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /**
   * Start typing in an element on the canvas. Returns false when the element
   * can't be edited in place (not a text widget, text from a dynamic tag…).
   */
  function startEdit(id, x, y) {
    var el = ownNode(id);
    var found = inlineSpec(el);
    if (!found || !E() || !E().inlineAllowed) {
      return false;
    }
    if (editing) {
      if (editing.id === id) {
        return true;
      }
      endEdit();
    }
    var name = E().inlineAllowed(id, found.spec.field);
    if (!name) {
      return false;
    }
    var target = found.target;
    // "(opens in a new tab)", for screen readers, is the link's and not typed text (Oculus).
    Array.prototype.forEach.call(target.querySelectorAll(".screen-reader-text"), function (n) {
      n.remove();
    });
    editing = {
      id: id,
      el: el,
      target: target,
      spec: found.spec,
      session: ++editSession,
      timer: 0,
      sent: null,
      stale: false,
      draggable: el.getAttribute("draggable"),
    };
    if ("html" !== found.spec.mode) {
      // Line breaks in the markup itself (after <br>) aren't typed text.
      (function strip(n) {
        Array.prototype.forEach.call(n.childNodes, function (c) {
          if (3 === c.nodeType) {
            c.nodeValue = c.nodeValue.replace(/[\r\n]+/g, "");
          } else {
            strip(c);
          }
        });
      })(target);
    }
    editing.sent = valueOf(editing);
    el.setAttribute("draggable", "false");
    el.classList.add("bpbc-editing");
    target.setAttribute("contenteditable", "html" === found.spec.mode ? "true" : "plaintext-only");
    if ("plaintext-only" !== target.contentEditable) {
      target.setAttribute("contenteditable", "true");
    }
    target.setAttribute("role", "textbox");
    target.setAttribute("aria-multiline", "line" === found.spec.mode ? "false" : "true");
    target.setAttribute("aria-label", t("inlineEdit").replace("%s", name));
    target.setAttribute("spellcheck", "true");
    target.addEventListener("keydown", onEditKey);
    target.addEventListener("input", queueSync);
    target.addEventListener("paste", onEditPaste);
    target.addEventListener("blur", onEditBlur);
    labelBar();
    target.focus({ preventScroll: true });
    if (undefined !== x) {
      caretAt(x, y, target);
    } else {
      var range = document.createRange();
      range.selectNodeContents(target);
      range.collapse(false);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    placeBar();
    schedule();
    return true;
  }

  /** Stop typing: send the final text; the editor re-renders the element from the server. */
  function endEdit(silent) {
    if (!editing) {
      return;
    }
    var ed = editing;
    if (!silent) {
      sync(true);
    } else {
      clearTimeout(ed.timer);
    }
    editing = null;
    var tg = ed.target;
    tg.removeEventListener("keydown", onEditKey);
    tg.removeEventListener("input", queueSync);
    tg.removeEventListener("paste", onEditPaste);
    tg.removeEventListener("blur", onEditBlur);
    ["contenteditable", "role", "aria-multiline", "aria-label", "spellcheck"].forEach(function (a) {
      tg.removeAttribute(a);
    });
    ed.el.classList.remove("bpbc-editing");
    if (null !== ed.draggable) {
      ed.el.setAttribute("draggable", ed.draggable);
    }
    fmtBar.style.display = "none";
    fmtBar.classList.remove("is-link");
    if (document.activeElement === tg) {
      tg.blur();
    }
    window.getSelection().removeAllRanges();
    schedule();
  }

  // A double click on text, or a click on text that is already selected, starts typing.
  root.addEventListener("dblclick", function (e) {
    var el = outer(e.target).closest(".bpb-el");
    if (el && !editing && !watching() && inlineSpec(el)) {
      if (selectedId !== el.dataset.id && E()) {
        E().select(el.dataset.id);
        selectedId = el.dataset.id;
      }
      startEdit(el.dataset.id, e.clientX, e.clientY);
    }
  });
  document.addEventListener(
    "mousedown",
    function (e) {
      if (editing && !editing.target.contains(e.target) && !fmtBar.contains(e.target)) {
        endEdit();
      }
    },
    true,
  );

  /* ------------------------------------------------------------------ */
  /* API for the editor                                                  */
  /* ------------------------------------------------------------------ */

  // Stylesheets this document makes: the admin's security policy blocks <style> text (Oculus).
  function ownSheet() {
    var sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
    return {
      set textContent(css) {
        sheet.replaceSync(css);
      },
    };
  }
  var liveCss = ownSheet();
  var kitCss = ownSheet();
  var fontLink = null;
  var kitFonts = {};

  function setFonts(url, slot) {
    if (!url) {
      return;
    }
    var l = slot && kitFonts[slot];
    if (!slot) {
      l = fontLink;
    }
    if (!l) {
      l = mk("link");
      l.rel = "stylesheet";
      document.head.appendChild(l);
      if (slot) {
        kitFonts[slot] = l;
      } else {
        fontLink = l;
      }
    }
    if (l.href !== url) {
      l.href = url;
    }
  }

  // Mark each Box with its direction and nesting level, for the outline labels and the
  // arrows in empty boxes. Read from the live layout so tablet/phone directions show too.
  var ARROW = { row: "→", column: "↓", grid: "▦" };
  function annotateBoxes() {
    Array.prototype.forEach.call(root.querySelectorAll(".bpb-con"), function (c) {
      var inner = c.querySelector(":scope > .bpb-con__inner");
      if (!inner) {
        return;
      }
      var cs = window.getComputedStyle(inner);
      var dir =
        "grid" === cs.display ? "grid" : 0 === cs.flexDirection.indexOf("row") ? "row" : "column";
      var depth = 0;
      for (
        var a = c;
        a && root.contains(a);
        a = a.parentElement ? a.parentElement.closest(".bpb-con") : null
      ) {
        depth++;
      }
      c.setAttribute("data-bpbc-dir", dir);
      c.setAttribute("data-bpbc-depth", String((depth - 1) % 4));
      c.setAttribute("data-bpbc-label", t("boxLevel").replace("%d", depth) + "  " + ARROW[dir]);
      if (inner.classList.contains("bpbc-empty")) {
        inner.setAttribute("data-flow", t("flow" + dir.charAt(0).toUpperCase() + dir.slice(1)));
      }
    });
  }
  window.addEventListener("resize", function () {
    annotateBoxes();
  });

  var ran = {};

  /** Elements inside scope matching sel, scope itself first when it matches. */
  function within(scope, sel) {
    var list = Array.prototype.slice.call(scope.querySelectorAll(sel));
    if (scope !== root && scope.matches && scope.matches(sel)) {
      list.unshift(scope);
    }
    return list;
  }

  // Editor-only touches on fresh markup: drag handles, empty-box hints, Element Studio scripts.
  function prepare(scope) {
    // Images inside widgets are not drag handles for the browser.
    within(scope, "img, a").forEach(function (n) {
      n.setAttribute("draggable", "false");
    });
    within(scope, ".bpb-widget").forEach(function (n) {
      if (!nestedOf(n.parentElement)) {
        n.setAttribute("draggable", "true");
      }
    });
    within(scope, ".bpb-column__wrap, .bpb-con__inner").forEach(function (n) {
      if (!n.children.length && !nestedOf(n)) {
        n.classList.add("bpbc-empty");
        n.setAttribute("data-empty", t("dropHere"));
      }
    });
    // Scripts from Element Studio elements don't run via innerHTML; run them once.
    within(scope, "script[data-bpb-studio]").forEach(function (sc) {
      var key = sc.getAttribute("data-bpb-studio");
      if (!ran[key]) {
        ran[key] = true;
        var n = document.createElement("script");
        n.textContent = sc.textContent;
        document.body.appendChild(n);
      }
      sc.remove();
    });
  }

  function initWidgets(scope) {
    if (window.BPB && window.BPB.init) {
      try {
        window.BPB.init(scope);
      } catch (err) {
        // A widget script error must never break the editor.
        if (window.console) {
          window.console.error(err);
        }
      }
    }
  }

  /* Page CSS, kept per element (see Css_Generator::parts() in PHP) so one
	   element's rules can be swapped while the rest of the page stays put. */
  var cssParts = null;
  var extraCss = {};
  function composeCss() {
    if (!cssParts) {
      return;
    }
    var els = cssParts.els || {};
    var raw = cssParts.raw || {};
    var out = "";
    (cssParts.queries || []).forEach(function (q) {
      var block = "";
      cssParts.order.forEach(function (id) {
        var e = els[id];
        if (e && e[q[0]]) {
          block += e[q[0]];
        }
      });
      if (block) {
        out += q[1] ? q[1] + "{" + block + "}" : block;
      }
    });
    var r = [];
    cssParts.order.forEach(function (id) {
      if (raw[id]) {
        r.push(raw[id]);
      }
    });
    out += r.join("\n") + (cssParts.tail || "");
    Object.keys(extraCss).forEach(function (id) {
      out += "\n" + extraCss[id];
    });
    liveCss.textContent = out;
  }

  // The element as rendered for the page (not one inside a Loop Grid item or similar).
  function ownNode(id) {
    var list = root.querySelectorAll('[data-id="' + CSS.escape(id) + '"]');
    for (var i = 0; i < list.length; i++) {
      if (!nestedOf(list[i].parentElement)) {
        return list[i];
      }
    }
    return null;
  }

  /** Swap one element's markup; false when it can't be done here (the editor then re-renders the page). */
  function replaceNode(id, html) {
    var old = ownNode(id);
    if (!old) {
      return false;
    }
    // Never pull the text out from under the caret: the editor syncs again when typing ends.
    if (editing && (old === editing.el || old.contains(editing.el))) {
      editing.stale = true;
      return true;
    }
    var tpl = document.createElement("template");
    tpl.innerHTML = html;
    var nu = tpl.content.firstElementChild;
    if (!nu || nu.getAttribute("data-id") !== id) {
      return false;
    }
    if (window.BPB && window.BPB.destroy) {
      try {
        window.BPB.destroy(old);
      } catch (err) {}
    }
    old.parentNode.replaceChild(tpl.content, old);
    prepare(nu);
    initWidgets(nu);
    restoreItems(nu);
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Tabs, Accordion, Toggle and Off-Canvas holding layouts               */
  /* ------------------------------------------------------------------ */

  // The item each such widget shows while editing (widget id => item key),
  // kept across re-renders so a changed setting doesn't jump back to the first tab.
  var shownItems = {};

  function showItem(widget, key) {
    if (!widget || !key) {
      return;
    }
    shownItems[widget.getAttribute("data-id")] = key;
    try {
      widget.dispatchEvent(new CustomEvent("bpb:show-item", { detail: { key: key } }));
    } catch (err) {}
  }

  // Show the tab / open the item / open the panel the element sits in, all the way up.
  function revealItem(id) {
    var el = id ? byId(id) : null;
    var n = el;
    while (n && n !== root) {
      var item = n.closest("[data-bpb-item]");
      if (!item || !root.contains(item)) {
        break;
      }
      var widget = item.closest(".bpb-widget");
      if (!widget) {
        break;
      }
      showItem(widget, item.getAttribute("data-bpb-item"));
      n = widget.parentElement;
    }
    // Off-canvas panels built in the widget: open while it or something in it is selected.
    var open = {};
    n = el;
    while (n && n !== root) {
      if (n.classList && n.classList.contains("bpb-widget-off-canvas")) {
        open[n.getAttribute("data-id")] = true;
      }
      n = n.parentElement;
    }
    Array.prototype.forEach.call(root.querySelectorAll(".bpbc-oc-lift"), function (a) {
      a.classList.remove("bpbc-oc-lift");
    });
    Array.prototype.forEach.call(root.querySelectorAll(".bpb-widget-off-canvas"), function (w) {
      var on = !!open[w.getAttribute("data-id")];
      w.classList.toggle("bpbc-oc-open", on);
      // Its Boxes stack their content; lift them so the panel covers the page (and a sticky header).
      for (var a = on ? w.parentElement : null; a && a !== root; a = a.parentElement) {
        a.classList.add("bpbc-oc-lift");
      }
    });
  }

  // After new markup: show the same items again.
  function restoreItems(scope) {
    Object.keys(shownItems).forEach(function (wid) {
      var w = byId(wid);
      if (!w) {
        delete shownItems[wid];
        return;
      }
      if (scope === root || scope.contains(w) || w.contains(scope)) {
        showItem(w, shownItems[wid]);
      }
    });
    revealItem(selectedId);
  }

  // A click on a tab or item title shows that item (the widget's own script
  // switches it); remember which, by the item key of the panel it controls.
  root.addEventListener("click", function (e) {
    var title = e.target.closest
      ? e.target.closest(".bpb-tabs__tab, .bpb-tabs__acc-title, .bpb-accordion__summary")
      : null;
    if (!title || nestedOf(title)) {
      return;
    }
    var widget = title.closest(".bpb-widget");
    var panel = title.hasAttribute("aria-controls")
      ? document.getElementById(title.getAttribute("aria-controls"))
      : title.parentElement;
    var key = panel && panel.getAttribute("data-bpb-item");
    if (widget && key) {
      shownItems[widget.getAttribute("data-id")] = key;
    }
  });

  var api = {
    placeHere: placeHere,
    render: function (html, css, fonts, parts) {
      if (editing) {
        endEdit(true);
      }
      extraCss = {};
      cssParts = parts || null;
      if (parts) {
        composeCss();
      } else {
        liveCss.textContent = css || "";
      }
      setFonts(fonts);
      if (window.BPB && window.BPB.destroy) {
        try {
          window.BPB.destroy(root);
        } catch (err) {}
      }
      root.innerHTML = html || "";
      dragWidths = [];
      prepare(root);
      annotateBoxes();
      addArea.classList.toggle("is-empty", !root.children.length);
      Array.prototype.forEach.call(document.querySelectorAll(".bpbc-loc-edit"), function (b) {
        b.textContent = t("edit_" + b.getAttribute("data-kind"));
      });
      Array.prototype.forEach.call(document.querySelectorAll(".bpbc-loc-ask"), function (a) {
        a.textContent = t("ask_" + a.getAttribute("data-kind"));
      });
      addArea.querySelector("[data-add] span").textContent = t("addSection");
      addArea.querySelector("[data-add-box] span").textContent = t("addBox");
      addArea.querySelector("[data-library] span").textContent = t("library");
      addArea.querySelector(".bpbc-add__hint").textContent = root.children.length ? "" : t("empty");
      initWidgets(root);
      restoreItems(root);
      placeHere();
    },
    /**
     * Update single elements from /render-elements results: swap their CSS,
     * and their markup only when it changed. Returns false when the page
     * needs a full render instead.
     */
    patch: function (items) {
      if (!cssParts) {
        return false;
      }
      var okAll = true;
      (items || []).forEach(function (it) {
        var c = it.css || {};
        var els = c.els || {};
        var raw = c.raw || {};
        (c.order || []).forEach(function (id) {
          if (cssParts.order.indexOf(id) < 0) {
            cssParts.order.push(id);
          }
          if (!cssParts.els || Array.isArray(cssParts.els)) {
            cssParts.els = {};
          }
          if (!cssParts.raw || Array.isArray(cssParts.raw)) {
            cssParts.raw = {};
          }
          if (els[id]) {
            cssParts.els[id] = els[id];
          } else {
            delete cssParts.els[id];
          }
          if (raw[id]) {
            cssParts.raw[id] = raw[id];
          } else {
            delete cssParts.raw[id];
          }
        });
        if (it.extra) {
          extraCss[it.id] = it.extra;
        } else {
          delete extraCss[it.id];
        }
        if (it.fonts) {
          setFonts(it.fonts, "el-" + it.id);
        }
        if (null !== it.html && undefined !== it.html && !replaceNode(it.id, it.html)) {
          okAll = false;
        }
      });
      composeCss();
      clearDragWidths();
      annotateBoxes();
      placeHere();
      return okAll;
    },
    /** Tables of contents list the headings as the canvas shows them now; false when it can't. */
    refreshToc: function () {
      if (window.BPB && window.BPB.refreshToc) {
        try {
          window.BPB.refreshToc();
          return true;
        } catch (err) {}
      }
      return false;
    },
    select: function (id) {
      if (editing && id !== editing.id) {
        endEdit();
      }
      selectedId = id;
      revealItem(id);
      var el = byId(id);
      if (el) {
        var r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
      schedule();
    },
    hover: function (id) {
      navHoverId = id;
      schedule();
    },
    startEdit: function (id) {
      return startEdit(id);
    },
    endEdit: function () {
      endEdit();
    },
    editingId: function () {
      return editing ? editing.id : null;
    },
    audit: function (strings) {
      return window.BPBAudit ? window.BPBAudit(root, strings) : [];
    },
    setMulti: function (ids) {
      multiIds = ids || [];
      schedule();
    },
    setMarks: function (ids) {
      markIds = (ids || []).slice(0, 400);
      schedule();
    },
    setNotes: function (map) {
      noteMap = map || {};
      schedule();
    },
    setKit: function (css, fonts) {
      kitCss.textContent = css || "";
      (fonts || []).forEach(function (f) {
        setFonts(
          "https://fonts.googleapis.com/css2?family=" +
            encodeURIComponent(f).replace(/%20/g, "+") +
            ":ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap",
          "kit-" + f,
        );
      });
    },
  };

  window.BPBCanvas = api;

  // Header/footer templates shown around the page: on hover, fade the part and offer to edit it.
  Array.prototype.forEach.call(
    document.querySelectorAll(".bpb-location[data-bpb-doc]"),
    function (loc) {
      // The one being edited is the canvas itself; it gets no prompt.
      if (loc.querySelector("#bpb-root")) {
        return;
      }
      var id = loc.getAttribute("data-bpb-doc");
      var kind = loc.classList.contains("bpb-location-footer")
        ? "footer"
        : loc.classList.contains("bpb-location-header")
          ? "header"
          : "template";
      var pop = mk("div", "bpbc-loc-pop");
      var card = mk("div", "bpbc-loc-card");
      var ask = mk("p", "bpbc-loc-ask");
      ask.setAttribute("data-kind", kind);
      var b = mk("button", "bpbc-loc-edit");
      b.type = "button";
      b.setAttribute("data-kind", kind);
      b.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (E() && E().openTemplate) {
          E().openTemplate(id);
        }
      });
      card.appendChild(ask);
      card.appendChild(b);
      pop.appendChild(card);
      if ("static" === window.getComputedStyle(loc).position) {
        loc.style.position = "relative";
      }
      loc.appendChild(pop);
    },
  );
  // While a header or footer is edited in place, the page is shown for reference:
  // hovering it offers to go back to editing the page.
  var staticBody = document.querySelector(".bpbc-static-body");
  if (staticBody) {
    var bodyPop = mk("div", "bpbc-loc-pop");
    var bodyCard = mk("div", "bpbc-loc-card");
    var bodyAsk = mk("p", "bpbc-loc-ask");
    bodyAsk.setAttribute("data-kind", "body");
    var bodyBtn = mk("button", "bpbc-loc-edit");
    bodyBtn.type = "button";
    bodyBtn.setAttribute("data-kind", "body");
    bodyBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (E() && E().returnToPage) {
        E().returnToPage();
      }
    });
    bodyCard.appendChild(bodyAsk);
    bodyCard.appendChild(bodyBtn);
    bodyPop.appendChild(bodyCard);
    if ("static" === window.getComputedStyle(staticBody).position) {
      staticBody.style.position = "relative";
    }
    staticBody.appendChild(bodyPop);
  }
  document.documentElement.classList.add("bpb-is-canvas");

  function connect() {
    if (P.BPBEditor && P.BPBEditor.canvasReady) {
      connected = true;
      P.BPBEditor.canvasReady(api);
    } else {
      setTimeout(connect, 50);
    }
  }
  connect();
})();
