/**
 * Editor application shell.
 */
import { setSheet } from "./sheets";
import { wp } from "./wp";
import {
  config,
  StoreContext,
  reducer,
  initialState,
  typeOf,
  titleOf,
  CONTENT_ONLY,
  isLocked,
  nestedInfo,
  settingsWithDefaults,
} from "./store";
import { keptIn, keptNow, lostKept } from "./kept";
import * as tree from "./tree";
import {
  WidgetsPanel,
  fitsHere,
  ElementPanel,
  Navigator,
  SiteSettingsPanel,
  PagePanel,
  noteRecentWidget,
} from "./panels";
import { DEVICES, MediaSource } from "./controls";
import { Icon, Button, openSection } from "./ui";
import { Ribbon } from "./ribbon";
import { LibraryModal, SaveTemplateDialog, HistoryPanel } from "./library";
import { CommandPalette } from "./palette";
import { NotesPanel } from "./notes";
import { A11yPanel } from "./a11y";
import { DeviceStage, DeviceChangesPanel } from "./device-preview";
import { deviceOverrides } from "./device-changes";
import { replaceElement } from "./replace";
import { PublishCheckDialog, runPublishCheck } from "./publish-check";
import { checkMode } from "./publish-gate";
import { useSaveSafety } from "./save-safety";
import { createPreview } from "./live-preview";
import { redrawHoverPreview } from "./force-state";
import { applyKit } from "./kit-live";
import { breakpointsChanged } from "./kit-css";
import { applyEditorHidden } from "./editor-hidden";
import { elementLabel } from "./navigator";
import { isItemBox, keepItemIds } from "./nested";
import { ContextMenu, elementMenuItems } from "./context-menu";
import { resetStylePatch } from "./style-reset";
import { ShortcutsDialog, shortcutFor } from "./shortcuts";
import { usePasteBridge } from "./clipboard";

// Oculus: the screen as Oculus lays it out (S-2970, S-3240).
import "../words";
import { t } from "../../i18n";
import {
  Opens,
  PlainBar,
  PlainElements,
  PlainFooter,
  PlainHeader,
  PlainPages,
  PlainPageSettings,
  PlainPart,
  PlainTabs,
  PlainTools,
  Screens,
} from "./plain";
import { pieceIn } from "./plain-elements";
import {
  NEW_COLUMN,
  columnEarlier,
  withColor,
  withHeight,
  withPicture,
  withShown,
} from "./plain-header";
import {
  addBeside,
  canMove,
  movePart,
  partName,
  partOf,
  partsOf,
  photoChosen,
  photoSide,
  pictureOf,
  pieceOf,
  turned,
} from "./plain-parts";

const { useReducer, useEffect, useRef, useState, useCallback, useMemo } = wp.element;
const { __, sprintf } = wp.i18n;
const apiFetch = wp.apiFetch;

const BP = config.breakpoints || {};
// Desktop must be wider than the largest "up to" breakpoint to show desktop styles.
// Other devices are shown in a device frame at their breakpoint's exact width (device-preview.jsx).
const TOP_BP = Math.max(BP.laptop || 0, BP.tablet_extra || 0, BP.tablet || 0);
const DESKTOP_WIDTH = "max(100%, " + (TOP_BP + 1) + "px)";
const DEVICE_LABELS = {
  desktop: __("Desktop", "blueprint-builder"),
  widescreen: __("Widescreen", "blueprint-builder"),
  laptop: __("Laptop", "blueprint-builder"),
  tablet_extra: __("Tablet (landscape)", "blueprint-builder"),
  tablet: __("Tablet", "blueprint-builder"),
  mobile_extra: __("Mobile (landscape)", "blueprint-builder"),
  mobile: __("Mobile", "blueprint-builder"),
};
const CLIP_KEY = "bpb-clipboard";
// The Box of a tab, accordion item or off-canvas panel (or a component slot) stays with its widget.
const slotMsg = () =>
  __(
    "This Box belongs to its widget (a tab, an item, a panel or a component slot). Add or remove what is inside it instead, or change the widget's items.",
    "blueprint-builder",
  );
const PANEL_W = { key: "bpb-panel-w", def: 320, min: 240, max: 560 };
const clampPanel = (v) => Math.max(PANEL_W.min, Math.min(PANEL_W.max, Math.round(v)));
// Per-browser preferences; storage can be blocked, so every access is guarded.
function prefGet(key, def) {
  try {
    const v = window.localStorage.getItem(key);
    return null === v ? def : v;
  } catch (e) {
    return def;
  }
}
function prefSet(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch (e) {}
}

function readClip() {
  try {
    return JSON.parse(window.localStorage.getItem(CLIP_KEY) || "null");
  } catch (e) {
    return null;
  }
}
function writeClip(v) {
  try {
    window.localStorage.setItem(CLIP_KEY, JSON.stringify(v));
  } catch (e) {}
}

/** Open-note count per element id, for the canvas markers. */
function noteCounts(list) {
  const out = {};
  (list || []).forEach((n) => {
    if (n.el && !n.resolved) {
      out[n.el] = (out[n.el] || 0) + 1;
    }
  });
  return out;
}

export default function App() {
  const [state, send] = useReducer(reducer, undefined, initialState);
  // One message at a time, each for its own time: an earlier one's end never takes a later one away.
  const toastTimer = useRef(0);
  const say = useCallback((msg, kind, ms) => {
    send({ type: "TOAST", toast: { msg, kind, t: Date.now() } });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => send({ type: "TOAST", toast: null }), ms);
  }, []);
  // A change that would take away an element the page always keeps is refused, and says why (T-205a).
  // Answers whether it was made. `asSaved`: a copy from the server, which is shown whatever it holds.
  const dispatch = useCallback((action) => {
    const { kept } = config.post;
    const hides =
      "UPDATE_SETTINGS" === action.type &&
      Object.keys(action.patch).some(
        // Another menu chosen where the main one was takes it away too (T-206a).
        (k) => "_draft" === k || "menu" === k || 0 === k.indexOf("_hide_"),
      );
    const now = stateRef.current;
    const lost =
      kept && kept.length && !action.asSaved && ("SET_ELEMENTS" === action.type || hides)
        ? lostKept(kept, reducer(now, action).elements, now.elements)
        : undefined;
    if (!lost) {
      send(action);
      return true;
    }
    say(lost.why, "info", 6000);
    return false;
  }, []);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** The element the page always keeps that is this one or inside it, if any (T-205d). */
  const keptOf = (id) => {
    const r = id ? tree.find(stateRef.current.elements, id) : null;
    return r ? keptIn(keptNow(config.post.kept, stateRef.current.elements), r.el) : undefined;
  };
  const frameRef = useRef(null);
  const canvasRef = useRef(null);
  const renderSeq = useRef(0);
  const [ctx, setCtx] = useState(null);
  const ctxRef = useRef(null);
  ctxRef.current = ctx;
  const [shortcuts, setShortcuts] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [libraryAt, setLibraryAt] = useState(null);
  // "Replace with…": the section or Box the library picker will replace.
  const [replaceAt, setReplaceAt] = useState(null);
  // "Check before publishing" dialog: { issues, status, blocked, resolve }.
  const [checkDlg, setCheckDlg] = useState(null);
  const [saveTpl, setSaveTpl] = useState(null);
  const [palette, setPalette] = useState(false);
  const [stylebook, setStylebook] = useState(false);
  const [panelW, setPanelW] = useState(() =>
    clampPanel(Number(prefGet(PANEL_W.key, PANEL_W.def)) || PANEL_W.def),
  );
  const [panelOpen, setPanelOpen] = useState(() => "0" !== prefGet("bpb-panel-open", "1"));
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const togglePanel = (open) => {
    setPanelOpen(open);
    prefSet("bpb-panel-open", open ? "1" : "0");
  };
  // Drag the panel's right edge to resize; the width is saved when the drag ends.
  const startPanelResize = (e) => {
    const grip = e.currentTarget;
    const startX = e.clientX;
    const startW = panelW;
    let last = startW;
    // Capture the pointer so the drag keeps going when the cursor leaves the edge.
    try {
      grip.setPointerCapture(e.pointerId);
    } catch (err) {}
    const move = (ev) => {
      last = clampPanel(startW + ev.clientX - startX);
      setPanelW(last);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("lostpointercapture", up);
      prefSet(PANEL_W.key, last);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("lostpointercapture", up);
  };
  const panelKey = (e) => {
    if ("ArrowLeft" === e.key || "ArrowRight" === e.key) {
      e.preventDefault();
      const next = clampPanel(panelW + ("ArrowRight" === e.key ? 16 : -16));
      setPanelW(next);
      prefSet(PANEL_W.key, next);
    }
  };
  const [dark, setDark] = useState(() => {
    try {
      return "1" === window.localStorage.getItem("bpb_editor_dark");
    } catch (e) {
      return false;
    }
  });
  const [wireframe, setWireframe] = useState(false);
  const [outlines, setOutlines] = useState(() => "1" === prefGet("bpb_outlines", "0"));
  const outlinesRef = useRef(outlines);
  outlinesRef.current = outlines;
  // "Changed on this device": outlines and a list of elements with their own values for the device.
  const [changesOn, setChangesOn] = useState(() => "1" === prefGet("bpb-device-changes", "0"));
  const changesRef = useRef(changesOn);
  changesRef.current = changesOn;
  // Zoom of the device frame, to map canvas coordinates to the editor window.
  const scaleRef = useRef(1);
  const docModeRef = useRef(null);
  const pageStash = useRef(null);
  const [leaveAsk, setLeaveAsk] = useState(null);
  const wireframeRef = useRef(false);
  wireframeRef.current = wireframe;
  useEffect(() => {
    const root = document.getElementById("bpb-editor");
    if (root) {
      root.classList.toggle("is-dark", dark && !plain);
    }
    try {
      window.localStorage.setItem("bpb_editor_dark", dark ? "1" : "0");
    } catch (e) {}
  }, [dark]);
  useEffect(() => {
    const doc = frameRef.current && frameRef.current.contentDocument;
    if (doc && doc.documentElement) {
      doc.documentElement.classList.toggle("bpbc-wireframe", wireframe);
    }
  }, [wireframe]);
  useEffect(() => {
    const doc = frameRef.current && frameRef.current.contentDocument;
    if (doc && doc.documentElement) {
      doc.documentElement.classList.toggle("bpbc-outlines", outlines);
    }
    prefSet("bpb_outlines", outlines ? "1" : "0");
  }, [outlines]);
  // Oculus (S-3240): the bar, the tabs under it and one panel on the left (plain.tsx).
  const plainData = config.plain || null;
  const plain = !!plainData;
  const inPart = !!(config.post || {}).templateType;
  // An exhibit is published whole; the footer is the site's, also when it is opened from an exhibit.
  const wholeExhibit = !!config.exhibit && "footer" !== (config.post || {}).templateType;
  const [visitor, setVisitor] = useState(false);
  // Which tab is open. A page opens on what can be put on it; a header or footer is the look of every page.
  const [tab, setTab] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    if (inPart) {
      return "look";
    }
    return "pages" === asked || ("details" === asked && config.exhibit) ? asked : "elements";
  });
  const [tools, setTools] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [placeName, setPlaceName] = useState(plainData ? plainData.name : "");
  useEffect(() => (config.exhibit ? config.exhibit.named(setPlaceName) : undefined), []);
  const layoutRef = useRef({});
  layoutRef.current = { plain, visitor };
  const dressCanvas = () => {
    const doc = frameRef.current && frameRef.current.contentDocument;
    if (doc && doc.documentElement) {
      doc.documentElement.classList.toggle("bpbc-plain", layoutRef.current.plain);
      doc.documentElement.classList.toggle("bpbc-visitor", layoutRef.current.visitor);
    }
    if (canvasRef.current && canvasRef.current.placeHere) {
      canvasRef.current.placeHere();
    }
  };
  useEffect(dressCanvas, [plain, visitor]);
  const stylebookRef = useRef(false);
  stylebookRef.current = stylebook;
  const [notes, setNotes] = useState(Array.isArray(config.notes) ? config.notes : []);
  const notesRef = useRef(notes);
  notesRef.current = notes;

  // A link from a mention email (…&bpb_note=id) opens the Notes panel.
  useEffect(() => {
    if (/[?&]bpb_note=/.test(window.location.search)) {
      dispatch({ type: "SET_PANEL", panel: "notes" });
    }
  }, []);

  const toast = useCallback((msg, kind = "info") => say(msg, kind, 3500), []);

  /** False when the page keeps something this would take away: then nothing changed, and it was said. */
  const setElements = (elements, key, label) =>
    dispatch({ type: "SET_ELEMENTS", elements, key, label });

  // Autosave, local backup, restore prompt, working draft of a live page, conflict check (save-safety.jsx).
  const safety = useSaveSafety({ state, stateRef, dispatch, toast, docModeRef });

  // Copy and paste through the system clipboard, between sites too (clipboard.js).
  const paster = usePasteBridge({ toast, paste: (id, el) => actions.paste(id, el) });

  /* ---------------- structural actions ---------------- */

  const placeWidget = (elements, widget, targetId, where) => {
    // Returns new elements with the widget, inner section or box placed.
    const isInnerSec = "section" === widget.elType;
    const isBox = "container" === widget.elType;
    const after = "after" === where;
    const atRoot = (idx) => {
      if (isBox) {
        const box =
          widget.settings && widget.settings.content_width
            ? widget
            : { ...widget, settings: { content_width: "boxed", ...(widget.settings || {}) } };
        return tree.insert(elements, null, idx, box);
      }
      const sec = tree.newSection([100]);
      sec.elements[0].elements = [widget];
      return tree.insert(elements, null, idx, sec);
    };
    const rootIndex = (found) => elements.findIndex((e) => e.id === found.path[0].id);
    // Inner sections may only live in a top-level section's column.
    const innerNotAllowedIn = (container, containerParent) =>
      isInnerSec &&
      ("container" === container.elType ||
        ("column" === container.elType && containerParent && containerParent.isInner));

    if (!targetId || "end" === where) {
      return atRoot(elements.length);
    }
    const t = tree.find(elements, targetId);
    if (!t) {
      return elements;
    }
    const el = t.el;
    // A component's slot Boxes only take content inside them.
    if (isItemBox(t.parent)) {
      where = "inside";
    }
    if (!t.parent && "inside" !== where) {
      return atRoot(t.index + (after ? 1 : 0));
    }
    if ("column" === el.elType || ("container" === el.elType && "inside" === where)) {
      if (innerNotAllowedIn(el, t.parent)) {
        return atRoot(rootIndex(t) + 1);
      }
      const index = "before" === where ? 0 : (el.elements || []).length;
      return tree.insert(elements, el.id, index, widget);
    }
    if (!t.parent) {
      // "inside" a top-level section: use its first column.
      const col = el.elements && el.elements[0];
      return col ? tree.insert(elements, col.id, col.elements.length, widget) : elements;
    }
    // Next to a widget, inner section or box, in the same parent.
    const parent = t.parent;
    const parentInfo = tree.find(elements, parent.id);
    if (innerNotAllowedIn(parent, parentInfo ? parentInfo.parent : null)) {
      return atRoot(rootIndex(t) + 1);
    }
    return tree.insert(elements, parent.id, t.index + (after ? 1 : 0), widget);
  };

  // A section holds only so many columns; said wherever one more is asked for.
  const fullSection = (sec) => {
    if (sec.elements.length < tree.MAX_COLUMNS) {
      return false;
    }
    /* translators: %d: how many columns */
    toast(
      sprintf(__("A section can hold up to %d columns.", "blueprint-builder"), tree.MAX_COLUMNS),
      "error",
    );
    return true;
  };

  const actions = {
    addWidget(type) {
      const s = stateRef.current;
      noteRecentWidget(type);
      if ("section" === type) {
        const sec = tree.newSection([100]);
        setElements(tree.insert(s.elements, null, s.elements.length, sec), null, "Added section");
        dispatch({ type: "SELECT", id: sec.elements[0].id });
        return;
      }
      const w = tree.newWidget(type);
      const sel = s.selectedId ? tree.find(s.elements, s.selectedId) : null;
      let next;
      if (sel && "widget" === sel.el.elType) {
        next = placeWidget(s.elements, w, sel.el.id, "after");
      } else if (sel && ("column" === sel.el.elType || "container" === sel.el.elType)) {
        next = placeWidget(s.elements, w, sel.el.id, "inside");
      } else if (sel && "section" === sel.el.elType && sel.el.elements.length) {
        next = placeWidget(s.elements, w, sel.el.elements[0].id, "inside");
      } else {
        next = placeWidget(s.elements, w, null, "end");
      }
      setElements(next, null, "Added " + titleOf(w));
      dispatch({ type: "SELECT", id: w.id });
    },
    dropNew(type, targetId, where) {
      const s = stateRef.current;
      noteRecentWidget(type);
      const w = tree.newWidget(type);
      setElements(placeWidget(s.elements, w, targetId, where), null, "Added " + titleOf(w));
      dispatch({ type: "SELECT", id: w.id });
    },
    // A new top-level section dropped before/after another section, or at the end (targetId null).
    insertSection(targetId, where, widths) {
      const s = stateRef.current;
      const tgt = targetId ? tree.find(s.elements, targetId) : null;
      if (targetId && (!tgt || tgt.parent)) {
        return;
      }
      const index = tgt ? tgt.index + ("after" === where ? 1 : 0) : s.elements.length;
      const sec = tree.newSection(Array.isArray(widths) && widths.length ? widths : [100]);
      setElements(tree.insert(s.elements, null, index, sec), null, "Added section");
      dispatch({ type: "SELECT", id: sec.elements[0].id });
    },
    moveElement(id, targetId, where) {
      const s = stateRef.current;
      if (id === targetId) {
        return;
      }
      const src = tree.find(s.elements, id);
      const tgt = tree.find(s.elements, targetId);
      if (!src || !tgt || tree.isAncestor(s.elements, id, targetId)) {
        return;
      }
      // A tab's / item's / panel's Box (or a component slot) stays with its widget.
      if (isItemBox(src.parent)) {
        toast(slotMsg(), "info");
        return;
      }
      let next = s.elements;
      const el = src.el;
      if ("section" === el.elType && !el.isInner) {
        if (tgt.parent) {
          return;
        }
        next = tree.move(s.elements, id, null, tgt.index + ("after" === where ? 1 : 0));
      } else if ("column" === el.elType) {
        if ("column" !== tgt.el.elType) {
          return;
        }
        const targetSec = tgt.parent;
        const other = targetSec.id !== src.parent.id;
        if (other && fullSection(targetSec)) {
          return;
        }
        next = tree.move(s.elements, id, targetSec.id, tgt.index + ("after" === where ? 1 : 0));
        // Never leave an empty section behind.
        const oldSec = tree.find(next, src.parent.id);
        if (oldSec && !oldSec.el.elements.length) {
          next = tree.remove(next, src.parent.id);
        }
        if (other) {
          next = tree.evenColumns(tree.evenColumns(next, src.parent.id), targetSec.id);
        }
      } else {
        const without = tree.remove(s.elements, id);
        next = placeWidget(without, el, targetId, where);
        if (next === without) {
          return;
        }
      }
      setElements(next, null, "Moved " + titleOf(src.el));
    },
    addSection(index, widths) {
      const s = stateRef.current;
      const sec = tree.newSection(widths);
      setElements(tree.insert(s.elements, null, index, sec), null, "Added section");
      dispatch({ type: "SELECT", id: sec.elements[0].id });
      dispatch({ type: "SET_PANEL", panel: "widgets" });
    },
    addColumn(sectionId) {
      const s = stateRef.current;
      const sec = tree.find(s.elements, sectionId);
      if (!sec || fullSection(sec.el)) {
        return;
      }
      const n = sec.el.elements.length + 1;
      const w = Math.round((100 / n) * 1000) / 1000;
      const updated = tree.setStructure(
        { ...sec.el, elements: [...sec.el.elements, tree.newColumn(w)] },
        Array(n).fill(w),
      );
      setElements(
        tree.update(s.elements, sectionId, () => updated),
        null,
        "Added column",
      );
    },
    duplicate(id) {
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!r) {
        return;
      }
      if (isItemBox(r.parent)) {
        toast(slotMsg(), "info");
        return;
      }
      if ("column" === r.el.elType && fullSection(r.parent)) {
        return;
      }
      const copy = tree.cloneWithNewIds(r.el);
      let next = tree.insert(s.elements, r.parent ? r.parent.id : null, r.index + 1, copy);
      if ("column" === r.el.elType) {
        const sec = tree.find(next, r.parent.id).el;
        const n = sec.elements.length;
        next = tree.update(next, sec.id, () =>
          tree.setStructure(sec, Array(n).fill(Math.round((100 / n) * 1000) / 1000)),
        );
      }
      setElements(next, null, "Duplicated " + titleOf(r.el));
      dispatch({ type: "SELECT", id: copy.id });
    },
    // Several at once, as one step: each copied after itself, and not again with what holds it.
    duplicateMany(ids) {
      const s = stateRef.current;
      let next = s.elements;
      let n = 0;
      ids.forEach((x) => {
        const r = tree.find(next, x);
        if (
          !r ||
          isItemBox(r.parent) ||
          isLocked(next, x) ||
          r.path.slice(0, -1).some((above) => ids.includes(above.id)) ||
          ("column" === r.el.elType && fullSection(r.parent))
        ) {
          return;
        }
        const parentId = r.parent ? r.parent.id : null;
        next = tree.insert(next, parentId, r.index + 1, tree.cloneWithNewIds(r.el));
        if ("column" === r.el.elType) {
          next = tree.evenColumns(next, parentId);
        }
        n++;
      });
      if (n) {
        /* translators: %d: number of elements */
        setElements(next, null, sprintf(__("Duplicated %d elements", "blueprint-builder"), n));
      }
    },
    remove(id) {
      const s = stateRef.current;
      const kept = keptOf(id);
      if (kept) {
        toast(kept.why, "info");
        return;
      }
      const r = tree.find(s.elements, id);
      if (!r) {
        return;
      }
      if (isItemBox(r.parent)) {
        toast(slotMsg(), "info");
        return;
      }
      let next = tree.remove(s.elements, id);
      if ("column" === r.el.elType) {
        const sec = tree.find(next, r.parent.id);
        if (sec && !sec.el.elements.length) {
          next = tree.remove(next, sec.el.id);
        } else if (sec) {
          const n = sec.el.elements.length;
          next = tree.update(next, sec.el.id, () =>
            tree.setStructure(sec.el, Array(n).fill(Math.round((100 / n) * 1000) / 1000)),
          );
        }
      }
      setElements(next, null, "Deleted " + titleOf(r.el));
      dispatch({ type: "SELECT", id: null });
    },
    copy(id) {
      const r = tree.find(stateRef.current.elements, id);
      if (r) {
        writeClip(r.el);
        // Also on the system clipboard, so it can be pasted into another site's editor.
        paster.copy(r.el);
        toast(__("Copied", "blueprint-builder"));
      }
    },
    // Paste from the system clipboard (a click: Paste button or menu), falling back to this site's copy.
    pasteFromClipboard(id) {
      paster.fromButton(id);
    },
    paste(id, given) {
      const clip = given || readClip();
      const s = stateRef.current;
      if (!clip || !clip.elType) {
        return;
      }
      const copy = tree.cloneWithNewIds(clip);
      const r = id ? tree.find(s.elements, id) : null;
      let next;
      if ("section" === copy.elType && !copy.isInner) {
        const top = r ? r.path[0] : null;
        const idx = top ? tree.find(s.elements, top.id).index + 1 : s.elements.length;
        next = tree.insert(s.elements, null, idx, copy);
      } else if ("column" === copy.elType) {
        const sec = r ? r.path.find((p) => "section" === p.elType) : null;
        if (!sec || fullSection(sec)) {
          return;
        }
        next = tree.insert(s.elements, sec.id, sec.elements.length, copy);
        next = tree.evenColumns(next, sec.id);
      } else {
        next = placeWidget(
          s.elements,
          copy,
          r ? r.el.id : null,
          r ? ("column" === r.el.elType ? "inside" : "after") : "end",
        );
      }
      setElements(next, null, "Pasted " + titleOf(copy));
      dispatch({ type: "SELECT", id: copy.id });
    },
    pasteStyle(id) {
      const clip = readClip();
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!clip || !r || clip.elType !== r.el.elType || clip.widgetType !== r.el.widgetType) {
        toast(__("Copy an element of the same type first.", "blueprint-builder"), "error");
        return;
      }
      const type = typeOf(r.el);
      const styleNames = new Set(
        type.controls
          .filter((c) => "content" !== c.tab)
          .flatMap((c) => DEVICES.map((d) => ("desktop" === d ? c.name : c.name + "_" + d))),
      );
      const patch = {};
      Object.keys(clip.settings || {}).forEach(
        (k) => styleNames.has(k) && (patch[k] = clip.settings[k]),
      );
      dispatch({ type: "UPDATE_SETTINGS", id, patch });
    },
    copyHtml(id) {
      const r = tree.find(stateRef.current.elements, id);
      if (!r) {
        return;
      }
      apiFetch({
        path: "/bpb/v1/render",
        method: "POST",
        data: { post_id: config.post.id, elements: [r.el], clean: 1 },
      })
        .then((res) => {
          const out = "<style>\n" + res.css + '\n</style>\n<div class="bpb">' + res.html + "</div>";
          return navigator.clipboard.writeText(out);
        })
        .then(() =>
          toast(
            __(
              "HTML and CSS copied. It looks right where Blueprint's front-end styles are loaded.",
              "blueprint-builder",
            ),
            "success",
          ),
        )
        .catch(() => toast(__("Could not copy to the clipboard.", "blueprint-builder"), "error"));
    },
    pasteParts(id, part) {
      const clip = readClip();
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!clip || !r) {
        toast(__("Copy an element first (right-click › Copy).", "blueprint-builder"), "error");
        return;
      }
      const src = clip.settings || {};
      const keysByPart = {
        interactions: (k) => "_interactions" === k,
        conditions: (k) => "_conditions" === k,
        classes: (k) => "_global_classes" === k || "_css_classes" === k,
        motion: (k) => /^_(animation|loop|sfx_|mfx_|scroll_fx|sticky)/.test(k),
      };
      let pick;
      if (keysByPart[part]) {
        pick = keysByPart[part];
      } else {
        if (clip.elType !== r.el.elType || clip.widgetType !== r.el.widgetType) {
          toast(__("Copy an element of the same type first.", "blueprint-builder"), "error");
          return;
        }
        const type = typeOf(r.el);
        const names = new Set(
          type.controls
            .filter((c) => c.tab === part)
            .flatMap((c) => DEVICES.map((d) => ("desktop" === d ? c.name : c.name + "_" + d))),
        );
        pick = (k) => names.has(k);
      }
      const patch = {};
      Object.keys(src).forEach((k) => pick(k) && (patch[k] = src[k]));
      // Tabs / Accordion / Toggle with item layouts: pasted items take this widget's
      // item ids by position, so its layouts stay where they are.
      const nest = nestedInfo(r.el);
      if (nest && nest.cfg.items && Array.isArray(patch[nest.cfg.items])) {
        const cur = settingsWithDefaults(r.el)[nest.cfg.items];
        patch[nest.cfg.items] = keepItemIds(patch[nest.cfg.items], Array.isArray(cur) ? cur : []);
      }
      if (!Object.keys(patch).length) {
        toast(
          __("The copied element has nothing of that kind to paste.", "blueprint-builder"),
          "info",
        );
        return;
      }
      dispatch({ type: "UPDATE_SETTINGS", id, patch });
      toast(__("Pasted.", "blueprint-builder"), "success");
    },
    insertTemplate(list, index, title) {
      const s = stateRef.current;
      let next = s.elements;
      let at = null === index || undefined === index || index < 0 ? next.length : index;
      let first = null;
      (list || []).forEach((raw) => {
        const copy = tree.cloneWithNewIds(raw);
        if ("widget" === copy.elType) {
          next = placeWidget(next, copy, null, "end");
        } else {
          next = tree.insert(next, null, at++, copy);
        }
        first = first || copy.id;
      });
      /* translators: %s: template name */
      setElements(
        next,
        null,
        sprintf(
          __("Inserted %s", "blueprint-builder"),
          title || __("template", "blueprint-builder"),
        ),
      );
      if (first) {
        dispatch({ type: "SELECT", id: first });
      }
    },
    // Swap a section or Box for a template, in the same place (one undo step).
    replaceWith(id, list, title) {
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!r) {
        return;
      }
      const res = replaceElement(s.elements, id, list);
      if ("nested-section" === res.error) {
        toast(
          __(
            "That template is made of classic sections, which can only sit at the top of the page. Pick one built with Boxes, or replace a top-level section.",
            "blueprint-builder",
          ),
          "error",
        );
        return;
      }
      if (res.error) {
        toast(__("That template is empty.", "blueprint-builder"), "error");
        return;
      }
      /* translators: 1: element name, 2: template name */
      const made = setElements(
        res.elements,
        null,
        sprintf(
          __("Replaced %1$s with %2$s", "blueprint-builder"),
          titleOf(r.el),
          title || __("a template", "blueprint-builder"),
        ),
      );
      if (!made) {
        return;
      }
      dispatch({ type: "SELECT", id: res.first });
      toast(__("Replaced. Undo with Ctrl+Z.", "blueprint-builder"), "success");
    },
    removeMany(ids) {
      const s = stateRef.current;
      const kept = ids.map(keptOf).find(Boolean);
      if (kept) {
        toast(kept.why, "info");
        return;
      }
      if (ids.some((x) => isLocked(s.elements, x))) {
        toast(__("Some of these are locked. Unlock them first.", "blueprint-builder"), "info");
        return;
      }
      let next = s.elements;
      ids.forEach((x) => {
        const r = tree.find(next, x);
        if (r && !isItemBox(r.parent) && "column" !== r.el.elType) {
          next = tree.remove(next, x);
        }
      });
      /* translators: %d: number of elements */
      setElements(next, null, sprintf(__("Deleted %d elements", "blueprint-builder"), ids.length));
      dispatch({ type: "SELECT", id: null });
    },
    nudge(id, dir) {
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!r || isItemBox(r.parent)) {
        return;
      }
      const siblings = r.parent ? r.parent.elements : s.elements;
      const to = r.index + dir;
      if ("column" === r.el.elType) {
        return;
      }
      if (to < 0 || to >= siblings.length) {
        // Oculus (S-3240): the first or last of its section goes on past the part beside that.
        const part = !config.post.templateType && partOf(s.elements, id);
        const alone = r.path.slice(0, -1).every((el) => 1 === el.elements.length);
        if (part && (part.id === id || alone) && canMove(s.elements, part.id, dir)) {
          const next = movePart(s.elements, part.id, dir, tree.uid);
          setElements(next, null, "Moved " + titleOf(r.el));
        }
        return;
      }
      // move() counts places before it takes the element out: one down is two along.
      setElements(
        tree.move(s.elements, id, r.parent ? r.parent.id : null, dir > 0 ? to + 1 : to),
        null,
        "Moved " + titleOf(r.el),
      );
    },
    wrap(id) {
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!r || "column" === r.el.elType || isItemBox(r.parent)) {
        return;
      }
      // Top-level sections can't sit in a Box; wrap widgets and Boxes.
      if ("section" === r.el.elType) {
        toast(
          __(
            "Sections can't go inside a Box. Use a Box instead of the section.",
            "blueprint-builder",
          ),
          "info",
        );
        return;
      }
      const box = { ...tree.newBox({}), elements: [r.el] };
      let next = tree.remove(s.elements, id);
      next = tree.insert(next, r.parent ? r.parent.id : null, r.index, box);
      setElements(next, null, __("Wrapped in a Box", "blueprint-builder"));
      dispatch({ type: "SELECT", id: box.id });
    },
    unwrap(id) {
      const s = stateRef.current;
      const r = tree.find(s.elements, id);
      if (!r || "container" !== r.el.elType || !(r.el.elements || []).length) {
        return;
      }
      if (isItemBox(r.parent)) {
        toast(slotMsg(), "info");
        return;
      }
      // Children of a top-level Box can only stay at the top if they're Boxes.
      if (!r.parent && r.el.elements.some((c) => "container" !== c.elType)) {
        toast(
          __(
            "This Box is at the top of the page, so its widgets need a Box to live in.",
            "blueprint-builder",
          ),
          "info",
        );
        return;
      }
      let next = tree.remove(s.elements, id);
      r.el.elements
        .slice()
        .reverse()
        .forEach((c) => {
          next = tree.insert(next, r.parent ? r.parent.id : null, r.index, c);
        });
      setElements(next, null, __("Removed the Box around its contents", "blueprint-builder"));
      dispatch({ type: "SELECT", id: r.el.elements[0].id });
    },
    saveAsComponent(id) {
      const r = tree.find(stateRef.current.elements, id);
      if (!r) {
        return;
      }
      // eslint-disable-next-line no-alert
      const title = window.prompt(
        __("Name for the new component:", "blueprint-builder"),
        titleOf(r.el),
      );
      if (null === title) {
        return;
      }
      const root =
        "widget" === r.el.elType
          ? { ...tree.newBox({ content_width: "full" }), elements: [r.el] }
          : r.el;
      apiFetch({ path: "/bpb/v1/components", method: "POST", data: { title, elements: [root] } })
        .then((res) => {
          config.components = res.components;
          const opts = { "": __("— Choose a component —", "blueprint-builder") };
          Object.values(res.components).forEach((c) => (opts[String(c.id)] = c.title));
          const ctl = (config.widgets.component.controls || []).find(
            (c) => "component_id" === c.name,
          );
          if (ctl) {
            ctl.options = opts;
          }
          const inst = {
            id: tree.uid(),
            elType: "widget",
            widgetType: "component",
            settings: { component_id: String(res.id) },
            elements: [],
          };
          const s = stateRef.current;
          const cur = tree.find(s.elements, id);
          if (!cur) {
            return;
          }
          const replacement = cur.parent
            ? inst
            : { ...tree.newBox({ content_width: "full" }), elements: [inst] };
          let next = tree.remove(s.elements, id);
          next = tree.insert(next, cur.parent ? cur.parent.id : null, cur.index, replacement);
          setElements(next, null, __("Saved as component", "blueprint-builder"));
          dispatch({ type: "SELECT", id: inst.id });
          toast(
            __("Component created. Edit it once and every use updates.", "blueprint-builder"),
            "success",
          );
        })
        .catch((e) =>
          toast(
            (e && e.message) || __("Could not create the component.", "blueprint-builder"),
            "error",
          ),
        );
    },
    saveAsTemplate(id) {
      const r = tree.find(stateRef.current.elements, id);
      if (r) {
        setSaveTpl({ type: "section", elements: [r.el] });
      }
    },
    resizeColumns(id, nextId, w1, w2) {
      const s = stateRef.current;
      const d = s.device;
      const key = "desktop" === d ? "_inline_size" : "_inline_size_" + d;
      let next = tree.update(s.elements, id, (el) => ({
        ...el,
        settings: { ...el.settings, [key]: w1 },
      }));
      next = tree.update(next, nextId, (el) => ({
        ...el,
        settings: { ...el.settings, [key]: w2 },
      }));
      setElements(next, "resize:" + id, "Resized columns");
    },
  };

  // Locked elements (and anything inside them) can't be moved, removed or rearranged.
  const lockedMsg = () =>
    toast(
      __("That element is locked. Unlock it first (right-click › Unlock).", "blueprint-builder"),
      "info",
    );
  [
    ["remove", 0],
    ["replaceWith", 0],
    ["duplicate", 0],
    ["nudge", 0],
    ["wrap", 0],
    ["unwrap", 0],
    ["moveElement", 0],
    ["moveElement", 1],
    ["dropNew", 1],
    ["pasteStyle", 0],
    ["pasteParts", 0],
    ["saveAsComponent", 0],
  ].forEach(([k, argIndex]) => {
    const orig = actions[k];
    if (!orig || orig.__lockGuard === argIndex) {
      return;
    }
    actions[k] = (...args) => {
      const id = args[argIndex];
      const target = "dropNew" === k || ("moveElement" === k && 1 === argIndex) ? id : id;
      if (target && isLocked(stateRef.current.elements, target)) {
        // Dropping next to a locked element is fine; only inside it is blocked.
        if (("dropNew" === k || "moveElement" === k) && 1 === argIndex && "inside" !== args[2]) {
          const r = tree.find(stateRef.current.elements, target);
          if (!r || !r.parent || !isLocked(stateRef.current.elements, r.parent.id)) {
            return orig(...args);
          }
        }
        lockedMsg();
        return undefined;
      }
      return orig(...args);
    };
    actions[k].__lockGuard = argIndex;
  });
  // Right-click › Reset style: clear the Style tab of one or more elements, as one undo step.
  actions.resetStyle = (ids) => {
    const s = stateRef.current;
    const list = (ids || []).filter((x) => tree.find(s.elements, x));
    if (list.some((x) => isLocked(s.elements, x))) {
      lockedMsg();
      return;
    }
    let next = s.elements;
    let n = 0;
    list.forEach((x) => {
      next = tree.update(next, x, (el) => {
        const patch = resetStylePatch(el, typeOf(el), DEVICES);
        if (!patch) {
          return el;
        }
        n++;
        const settings = { ...(el.settings || {}) };
        Object.keys(patch).forEach((k) =>
          undefined === patch[k] ? delete settings[k] : (settings[k] = patch[k]),
        );
        return { ...el, settings };
      });
    });
    if (!n) {
      toast(__("There is no style to reset.", "blueprint-builder"), "info");
      return;
    }
    const one = 1 === list.length ? tree.find(s.elements, list[0]) : null;
    /* translators: %s: element name */
    setElements(
      next,
      null,
      one
        ? sprintf(__("Reset style of %s", "blueprint-builder"), titleOf(one.el))
        : __("Reset style", "blueprint-builder"),
    );
    toast(__("Style reset. Undo with Ctrl+Z.", "blueprint-builder"), "success");
  };
  actions.setLock = (id, on) => {
    dispatch({ type: "UPDATE_SETTINGS", id, patch: { _locked: on ? "yes" : undefined } });
    toast(
      on
        ? __("Locked. It can't be moved, deleted or restyled until unlocked.", "blueprint-builder")
        : __("Unlocked.", "blueprint-builder"),
      "success",
    );
  };

  // Content-only editors can't change the page structure.
  if (CONTENT_ONLY) {
    [
      "addWidget",
      "dropNew",
      "insertSection",
      "moveElement",
      "duplicate",
      "duplicateMany",
      "remove",
      "replaceWith",
      "paste",
      "pasteStyle",
      "insertTemplate",
      "addSection",
      "addColumn",
      "resizeColumns",
      "saveAsComponent",
      "saveAsTemplate",
      "nudge",
      "wrap",
      "unwrap",
      "pasteParts",
      "removeMany",
      "resetStyle",
      "pasteFromClipboard",
    ].forEach((k) => {
      if (actions[k]) {
        actions[k] = () =>
          toast(
            __("Your account can edit text, links and images only.", "blueprint-builder"),
            "info",
          );
      }
    });
  }

  /* ---------------- canvas bridge ---------------- */

  useEffect(() => {
    window.BPBEditor = {
      select: (id, add) =>
        !layoutRef.current.visitor && dispatch({ type: add ? "MULTI_TOGGLE" : "SELECT", id }),
      // The place at the end of a page to drag something to (S-3240): "end", "none" for a header or footer, or as Blueprint has it.
      addPlace: () => {
        if (!layoutRef.current.plain || stylebookRef.current) {
          return null;
        }
        return config.post.templateType ? "none" : "end";
      },
      edit: (id) => dispatch({ type: "SELECT", id }),
      hover: (id) => dispatch({ type: "HOVER", id }),
      addSection: (index, widths) => actions.addSection(index, widths),
      addColumn: (id) => actions.addColumn(id),
      dropNew: (type, targetId, where) => dropTile(type, targetId, where),
      insertSection: (targetId, where, widths) => actions.insertSection(targetId, where, widths),
      moveElement: (id, targetId, where) => actions.moveElement(id, targetId, where),
      duplicate: (id) => actions.duplicate(id),
      remove: (id) => actions.remove(id),
      resizeColumns: (id, nextId, w1, w2) => actions.resizeColumns(id, nextId, w1, w2),
      contextMenu: (id, x, y) => {
        const rect = frameRef.current.getBoundingClientRect();
        const z = scaleRef.current || 1;
        if (!stateRef.current.multi.includes(id)) {
          dispatch({ type: "SELECT", id });
        }
        // The menu keeps itself on screen (context-menu.jsx).
        setCtx({ id, x: rect.left + x * z, y: rect.top + y * z });
      },
      closeMenus: () => setCtx(null),
      openLibrary: (index) => setLibraryAt(undefined === index ? -1 : index),
      openTemplate: (id) => {
        if (id === (config.post || {}).templateType) {
          return; // It is what is open.
        }
        if (plainData && "header" === id) {
          openTabRef.current("look");
          return;
        }
        if (plainData && "footer" === id && plainData.footer) {
          goTo(plainData.footer);
          return;
        }
        if (plainData) {
          return;
        }
        guardLeave(() => openDoc(id));
      },
      returnToPage: () => guardLeave(() => afterSave(returnToPage)),
      openNotes: (id) => {
        dispatch({ type: "SET_PANEL", panel: "notes" });
        dispatch({ type: "SELECT", id });
      },
      key: (e) => onKey(e),
      // Typing on the canvas (canvas.js): which elements may be edited in place, and their text.
      inlineAllowed: (id, field) => {
        const st = stateRef.current;
        const r = tree.find(st.elements, id);
        const set = (r && r.el.settings) || {};
        if (!r || isLocked(st.elements, id) || (set.__dynamic__ && set.__dynamic__[field])) {
          return false;
        }
        // Shortcodes in the text would be replaced by what they show.
        if ("editor" === field && /\[[a-z][\w-]*[\s\]\/]/i.test(String(set.editor || ""))) {
          return false;
        }
        return titleOf(r.el);
      },
      inlineInput: (id, field, value, session) =>
        dispatch({
          type: "UPDATE_SETTINGS",
          id,
          patch: { [field]: value },
          key: "inline:" + id + ":" + session,
        }),
      inlineEnd: (id, session, field, value) =>
        preview.current && preview.current.refresh(id, field ? { [field]: value } : null),
      canvasReady: (api) => {
        canvasRef.current = api;
        dressCanvas();
        if (frameRef.current && frameRef.current.contentDocument) {
          frameRef.current.contentDocument.documentElement.classList.toggle(
            "bpbc-wireframe",
            wireframeRef.current,
          );
          frameRef.current.contentDocument.documentElement.classList.toggle(
            "bpbc-outlines",
            outlinesRef.current,
          );
        }
        if (CONTENT_ONLY && frameRef.current && frameRef.current.contentDocument) {
          frameRef.current.contentDocument.documentElement.classList.add("bpbc-content-only");
        }
        doRender(stateRef.current.elements);
        paster.watch(frameRef.current && frameRef.current.contentDocument);
        setSheet(
          frameRef.current && frameRef.current.contentDocument,
          "site",
          config.siteCss || "",
        );
        setSheet(
          frameRef.current && frameRef.current.contentDocument,
          "around",
          config.aroundCss || "",
        );
        setSheet(
          frameRef.current && frameRef.current.contentDocument,
          "base",
          config.baseCss || "",
        );
        applyKit(frameRef.current && frameRef.current.contentDocument, api, stateRef.current.kit);
        applyEditorHidden(frameRef.current && frameRef.current.contentDocument);
        if (api.setNotes) {
          api.setNotes(noteCounts(notesRef.current));
        }
        if (api.setMarks) {
          const st = stateRef.current;
          api.setMarks(
            changesRef.current && "desktop" !== st.device
              ? deviceOverrides(st.elements, st.device).map((x) => x.id)
              : [],
          );
        }
      },
      getState: () => stateRef.current,
      // The name shown on the canvas selection: a custom name from the Structure panel, if any.
      // Whether the page always keeps it, or something in it (T-205d): no Delete on the canvas.
      isKept: (id) => !!keptOf(id),
      labelOf: (id) => {
        const r = id ? tree.find(stateRef.current.elements, id) : null;
        if (!r) {
          return "";
        }
        // A custom name, or which tab / item / panel a Box holds.
        const named = r.el.settings && r.el.settings._title;
        return named || (r.parent && "widget" === r.parent.elType)
          ? elementLabel(r.el, r.parent)
          : "";
      },
      typeOf,
      titleOf,
      presets: tree.PRESETS,
      i18n: {
        dropHere: __("Drag a widget here", "blueprint-builder"),
        boxGoesHere: __("Box goes here", "blueprint-builder"),
        dropInside: __("Drop inside", "blueprint-builder"),
        flowRow: __("→  →  →   side by side", "blueprint-builder"),
        flowColumn: __("↓   stacked top to bottom", "blueprint-builder"),
        flowGrid: __("▦   grid", "blueprint-builder"),
        /* translators: %d: how deep the box is nested, 1 for a top-level box. */
        boxLevel: __("Box %d", "blueprint-builder"),
        addSection: __("Add section", "blueprint-builder"),
        addBox: __("Add box", "blueprint-builder"),
        library: __("Library", "blueprint-builder"),
        notes: __("Open notes", "blueprint-builder"),
        edit_header: __("Edit header ↗", "blueprint-builder"),
        edit_footer: __("Edit footer ↗", "blueprint-builder"),
        edit_template: __("Edit template ↗", "blueprint-builder"),
        ask_header: __("This header appears on every page. Edit it?", "blueprint-builder"),
        ask_footer: __("This footer appears on every page. Edit it?", "blueprint-builder"),
        ask_template: __(
          "This section appears on pages that use it. Edit it?",
          "blueprint-builder",
        ),
        edit_body: __("Edit this page", "blueprint-builder"),
        ask_body: __(
          "The page is shown for reference while you edit the header or footer.",
          "blueprint-builder",
        ),
        structure: __("Select your structure", "blueprint-builder"),
        /* translators: %s: element name, e.g. Heading */
        inlineEdit: __("Edit text: %s. Press Escape to finish.", "blueprint-builder"),
        dropHere: t("builder.plain.drop"),
        fmtBar: __("Text formatting", "blueprint-builder"),
        fmtBold: __("Bold", "blueprint-builder"),
        fmtItalic: __("Italic", "blueprint-builder"),
        fmtLink: __("Link", "blueprint-builder"),
        fmtClear: __("Clear formatting", "blueprint-builder"),
        fmtUrl: __("Link address", "blueprint-builder"),
        fmtApply: __("Apply", "blueprint-builder"),
        edit: __("Edit", "blueprint-builder"),
        duplicate: __("Duplicate", "blueprint-builder"),
        remove: __("Delete", "blueprint-builder"),
        move: __("Drag to move", "blueprint-builder"),
        addColumn: __("Add column", "blueprint-builder"),
        empty: __("Start by adding a section", "blueprint-builder"),
      },
    };
  });

  // Live preview (live-preview.js): element changes update just those elements; the rest renders the page.
  const preview = useRef(null);
  if (!preview.current) {
    preview.current = createPreview({
      fetch: apiFetch,
      state: () => stateRef.current,
      canvas: () => canvasRef.current,
      postId: () => config.post.id,
      stylebook: () => stylebookRef.current,
      busy: setRendering,
      drawn: redrawHoverPreview,
      error: (e) =>
        toast((e && e.message) || __("Preview failed to update.", "blueprint-builder"), "error"),
    });
  }
  const doRender = () => {
    if (frameRef.current && frameRef.current.contentDocument) {
      frameRef.current.contentDocument.documentElement.classList.toggle(
        "bpbc-stylebook",
        stylebookRef.current,
      );
    }
    preview.current.reset();
  };

  useEffect(() => {
    if (canvasRef.current) {
      preview.current.change();
    }
  }, [state.elements]);

  useEffect(() => {
    if (!canvasRef.current) {
      return undefined;
    }
    const t = setTimeout(() => {
      if (frameRef.current && frameRef.current.contentDocument) {
        frameRef.current.contentDocument.documentElement.classList.toggle(
          "bpbc-stylebook",
          stylebookRef.current,
        );
      }
      preview.current.full();
    }, 120);
    return () => clearTimeout(t);
  }, [state.pageSettings, state.renderTick, stylebook, state.presets]);

  useEffect(() => {
    if (canvasRef.current) {
      canvasRef.current.select(state.selectedId);
    }
  }, [state.selectedId]);

  useEffect(() => {
    if (canvasRef.current) {
      canvasRef.current.hover(state.hoverId);
    }
  }, [state.hoverId]);

  useEffect(() => {
    if (canvasRef.current && canvasRef.current.setMulti) {
      canvasRef.current.setMulti(state.multi);
    }
  }, [state.multi]);

  useEffect(() => {
    if (canvasRef.current && canvasRef.current.setNotes) {
      canvasRef.current.setNotes(noteCounts(notes));
    }
  }, [notes]);

  const deviceChanges =
    "desktop" === state.device ? [] : deviceOverrides(state.elements, state.device);
  const deviceChangeIds = deviceChanges.map((x) => x.id).join(",");
  useEffect(() => {
    prefSet("bpb-device-changes", changesOn ? "1" : "0");
    if (canvasRef.current && canvasRef.current.setMarks) {
      canvasRef.current.setMarks(changesOn && deviceChangeIds ? deviceChangeIds.split(",") : []);
    }
  }, [changesOn, deviceChangeIds]);

  useEffect(() => {
    if (canvasRef.current) {
      applyKit(frameRef.current && frameRef.current.contentDocument, canvasRef.current, state.kit);
    }
  }, [state.kit]);

  /* ---------------- save ---------------- */

  // One save at a time: a second Ctrl+S or Update while one is in flight would
  // send stale base versions and trip a false "changed elsewhere" conflict.
  const savingRef = useRef(false);

  const doSave = (status, extra) => {
    if (savingRef.current) {
      return Promise.resolve(false);
    }
    savingRef.current = true;
    itselfRef.current = !!(extra && extra.byItself);
    const s = stateRef.current;
    const sent = { elements: s.elements, title: s.title, pageSettings: s.pageSettings };
    dispatch({ type: "SAVE_START" });
    return apiFetch({
      path: "/bpb/v1/save",
      method: "POST",
      data: {
        post_id: config.post.id,
        elements: s.elements,
        title: s.title,
        page_settings: s.pageSettings,
        ...safety.saveData(status, extra),
      },
    })
      .then((res) => {
        savingRef.current = false;
        const now = stateRef.current;
        const unchanged =
          now.elements === sent.elements &&
          now.title === sent.title &&
          now.pageSettings === sent.pageSettings;
        dispatch({ type: "SAVE_DONE", status: res.status, sent });
        safety.saved(res, !unchanged, !!(extra && extra.byItself));
        if (extra && extra.byItself) {
          return true;
        }
        toast(
          safety.savedMessage(res) ||
            ("publish" === res.status
              ? __("Saved and live", "blueprint-builder")
              : __("Draft saved", "blueprint-builder")),
          "success",
        );
        return true;
      })
      .catch((e) => {
        savingRef.current = false;
        // Not tried by itself again until something changes (Oculus, S-2950).
        refusedRef.current = sent;
        safety.refused();
        dispatch({ type: "SAVE_FAIL" });
        // The page changed elsewhere since it was opened: ask before overwriting.
        if (safety.isConflict(e)) {
          return safety.conflict(e, () => doSave(status, { force: true }));
        }
        // "Block errors": the server found problems and refused to publish.
        if (e && "bpb_publish_blocked" === e.code && e.data && Array.isArray(e.data.issues)) {
          return new Promise((resolve) =>
            setCheckDlg({
              issues: e.data.issues,
              status,
              blocked: false !== e.data.blocked,
              resolve,
            }),
          );
        }
        toast(
          (e && e.message) ||
            __("Could not save. Check your connection and try again.", "blueprint-builder"),
          "error",
        );
        return false;
      });
  };

  // Oculus (S-2950): a page of an exhibit saves its draft by itself, a moment
  // after the last change. Never while a header or footer is open in place.
  const refusedRef = useRef(null);
  const itselfRef = useRef(false);
  const waitingRef = useRef(null);
  useEffect(() => {
    const r = refusedRef.current;
    const refused =
      r &&
      r.elements === state.elements &&
      r.title === state.title &&
      r.pageSettings === state.pageSettings;
    if (!config.savesItself || !state.dirty || state.saving || docModeRef.current || refused) {
      return undefined;
    }
    const timer = setTimeout(() => doSave("draft", { byItself: true }), 2000);
    return () => clearTimeout(timer);
  }, [state.elements, state.title, state.pageSettings, state.dirty, state.saving]);

  /*
   * Save. Publishing (or updating a live page) first runs the accessibility
   * and performance checks, unless Site Settings › Before publishing is off.
   * Resolves true when saved.
   */
  const save = (status) => {
    if (savingRef.current && itselfRef.current) {
      // Oculus (S-2950): one that saves by itself is let finish, then this one goes.
      return new Promise((resolve) => {
        clearTimeout(waitingRef.current);
        waitingRef.current = setTimeout(() => save(status).then(resolve), 150);
      });
    }
    if (stateRef.current.saving || savingRef.current) {
      return Promise.resolve(false);
    }
    if ("publish" !== status || "off" === checkMode(config)) {
      return doSave(status);
    }
    dispatch({ type: "SAVE_START" });
    const canvas = stylebookRef.current ? null : canvasRef.current;
    return runPublishCheck(canvas, stateRef.current.elements).then((issues) => {
      dispatch({ type: "SAVE_FAIL" });
      if (!issues.length) {
        return doSave(status);
      }
      return new Promise((resolve) =>
        setCheckDlg({ issues, status, blocked: issues.some((i) => i.stop), resolve }),
      );
    });
  };

  const saveKit = () => {
    const before = stateRef.current.kitSaved;
    apiFetch({ path: "/bpb/v1/kit", method: "POST", data: stateRef.current.kit })
      .then((kit) => {
        config.kit = kit;
        config.kitLive = kit;
        config.publishCheck = { ...(config.publishCheck || {}), mode: kit.publish_check || "warn" };
        dispatch({ type: "SET_KIT", kit, saved: true });
        toast(
          __("Site settings saved. They are live on every page.", "blueprint-builder"),
          "success",
        );
        // The canvas already shows them; only new breakpoints need a fresh preview.
        if (frameRef.current && breakpointsChanged(before, kit)) {
          canvasRef.current = null;
          frameRef.current.src = frameRef.current.src;
        }
      })
      .catch((e) =>
        toast(
          (e && e.message) || __("Could not save site settings.", "blueprint-builder"),
          "error",
        ),
      );
  };

  // Oculus (S-2970): to another screen, with what waits here saved first where it saves by itself.
  // The site's own asks, as it saves only when told to.
  const leavingRef = useRef(false);
  const goTo = (href) => {
    const go = () => {
      leavingRef.current = true;
      window.location.href = href;
    };
    if (stateRef.current.dirty && !docModeRef.current) {
      if (config.savesItself) {
        save("draft").then((ok) => ok && setTimeout(go, 50));
      } else {
        setLeaveAsk({ next: go });
      }
      return;
    }
    go();
  };
  const sayError = useCallback(
    (e) => toast((e && e.message) || __("Could not save.", "blueprint-builder"), "error"),
    [],
  );

  /* ---------------- header and footer in place ---------------- */

  // Run next(), asking first when a header or footer being edited has unsaved changes.
  const guardLeave = (next) => {
    if (docModeRef.current && stateRef.current.dirty) {
      setLeaveAsk({ next });
      return;
    }
    next();
  };

  // A save on its way belongs to what is open now: its answer is let come first.
  const afterSave = (next) => {
    if (savingRef.current) {
      setTimeout(() => afterSave(next), 150);
      return;
    }
    next();
  };
  // Open a header or footer in this editor. The page is kept in memory.
  const openDoc = (id) => {
    const show = (doc) => {
      if (!docModeRef.current) {
        safety.beforeDoc();
        pageStash.current = {
          state: { ...stateRef.current, saving: false },
          config: config.post,
          canvasUrl: (config.post || {}).canvasUrl || "",
        };
      }
      const page = pageStash.current;
      const sep = page.canvasUrl.indexOf("?") >= 0 ? "&" : "?";
      config.post = {
        ...page.config,
        id: doc.id,
        title: doc.title,
        status: doc.status,
        postType: doc.postType,
        templateType: doc.templateType,
        canvasUrl: page.canvasUrl + sep + "bpb_edit_doc=" + doc.id,
        // What a header always keeps, not what the page does.
        kept: doc.kept || [],
        toKeep: [],
      };
      docModeRef.current = { kind: doc.templateType, id: doc.id };
      safety.loadDoc(doc);
      canvasRef.current = null;
      dispatch({
        type: "LOAD_DOC",
        elements: doc.elements,
        pageSettings: doc.pageSettings,
        title: doc.title,
        status: doc.status,
      });
    };
    apiFetch({ path: "/bpb/v1/document/" + encodeURIComponent(id) })
      .then((doc) => afterSave(() => show(doc)))
      .catch((e) =>
        toast((e && e.message) || __("Could not open that.", "blueprint-builder"), "error"),
      );
  };

  const returnToPage = () => {
    const page = pageStash.current;
    if (!page) {
      return;
    }
    pageStash.current = null;
    docModeRef.current = null;
    canvasRef.current = null;
    config.post = page.config;
    safety.leaveDoc();
    dispatch({ type: "RESTORE", state: page.state });
  };

  const leaveSave = () => {
    const next = leaveAsk.next;
    // A live header or footer keeps its changes as a draft, like Ctrl+S.
    save(safety.draftsOn(stateRef.current.status) ? "draft" : "").then((ok) => {
      setLeaveAsk(null);
      if (ok) {
        next();
      }
    });
  };

  const leaveDiscard = () => {
    const next = leaveAsk.next;
    setLeaveAsk(null);
    safety.dropUnsaved();
    next();
  };

  /* ---------------- keyboard ---------------- */

  // The shortcuts added with the cheat sheet (shortcuts.jsx). Refs only: onKey is bound once.
  function runShortcut(id) {
    const s = stateRef.current;
    if ("shortcuts" === id) {
      setShortcuts((v) => !v);
    } else if ("device" === id) {
      const next = DEVICES[(DEVICES.indexOf(s.device) + 1) % DEVICES.length];
      dispatch({ type: "SET_DEVICE", device: next });
      /* translators: %s: device name */
      toast(sprintf(__("Previewing on %s", "blueprint-builder"), DEVICE_LABELS[next] || next));
    } else if ("panel" === id) {
      togglePanel(!panelOpenRef.current);
    } else if ("history" === id) {
      dispatch({ type: "SET_PANEL", panel: "history" });
      togglePanel(true);
    } else if ("library" === id && !CONTENT_ONLY) {
      setLibraryAt(-1);
    } else if ("menu" === id && s.selectedId) {
      // The right-click menu from the keyboard, at the selected element's top left corner.
      const doc = frameRef.current && frameRef.current.contentDocument;
      const node =
        doc &&
        doc.querySelector(
          '[data-id="' +
            (window.CSS && window.CSS.escape ? window.CSS.escape(s.selectedId) : s.selectedId) +
            '"]',
        );
      const r = node ? node.getBoundingClientRect() : { left: 20, top: 20 };
      window.BPBEditor.contextMenu(s.selectedId, Math.max(0, r.left) + 12, Math.max(0, r.top) + 12);
    } else if ("structure" === id) {
      const inside =
        document.activeElement &&
        document.activeElement.closest &&
        document.activeElement.closest(".bpb-navigator");
      if (s.navigator && !inside) {
        focusStructure();
      } else {
        if (!s.navigator) {
          focusStructure();
        }
        dispatch({ type: "TOGGLE_NAVIGATOR" });
      }
    }
  }

  // Keyboard focus to the selected row in Structure (or its first row).
  function focusStructure() {
    setTimeout(() => {
      const nav = document.querySelector(".bpb-navigator");
      const row =
        nav &&
        (nav.querySelector(".bpb-navigator__row.is-selected .bpb-navigator__label") ||
          nav.querySelector(".bpb-navigator__label"));
      if (row) {
        row.focus();
      }
    }, 60);
  }

  function onKey(e) {
    const s = stateRef.current;
    const tag = (e.target && e.target.tagName) || "";
    const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && "s" === k) {
      e.preventDefault();
      // On a live page Ctrl+S keeps a draft; Update publishes it.
      save("publish" === s.status ? (safety.draftsOn(s.status) ? "draft" : "publish") : "");
      return;
    }
    if (mod && "k" === k) {
      e.preventDefault();
      setPalette((v) => !v);
      return;
    }
    // Shortcuts that work anywhere, also while typing in a field (shortcuts.jsx lists them all).
    const sc = shortcutFor(e);
    if (sc && !(typing && "menu" === sc)) {
      e.preventDefault();
      runShortcut(sc);
      return;
    }
    // The keys below change the page: not while it is seen as a visitor does, nor under an open window.
    if (
      typing ||
      layoutRef.current.visitor ||
      document.querySelector('[aria-modal="true"], dialog[open]')
    ) {
      return;
    }
    // Enter on selected text (canvas, or its row in Structure) types in it on the canvas.
    if (
      "enter" === k &&
      !mod &&
      !e.altKey &&
      s.selectedId &&
      s.multi.length < 2 &&
      canvasRef.current &&
      canvasRef.current.startEdit &&
      (!/BUTTON|^A$/.test(tag) ||
        (e.target.closest && e.target.closest(".bpb-navigator__row.is-selected")))
    ) {
      // Keyboard focus moves into the canvas, onto the text.
      if (canvasRef.current.startEdit(s.selectedId)) {
        e.preventDefault();
        return;
      }
    }
    if (mod && "z" === k && !e.shiftKey) {
      e.preventDefault();
      dispatch({ type: "UNDO" });
    } else if (mod && (("z" === k && e.shiftKey) || "y" === k)) {
      e.preventDefault();
      dispatch({ type: "REDO" });
    } else if (s.selectedId && ("delete" === k || "backspace" === k)) {
      e.preventDefault();
      if (s.multi.length > 1) {
        actions.removeMany(s.multi);
      } else {
        actions.remove(s.selectedId);
      }
    } else if (s.selectedId && mod && "d" === k) {
      e.preventDefault();
      if (s.multi.length > 1) {
        actions.duplicateMany(s.multi);
      } else {
        actions.duplicate(s.selectedId);
      }
    } else if (s.selectedId && mod && "c" === k) {
      actions.copy(s.selectedId);
    } else if (mod && e.shiftKey && "v" === k && s.selectedId) {
      e.preventDefault();
      actions.pasteStyle(s.selectedId);
    } else if (mod && "v" === k) {
      // The browser's paste event brings the system clipboard (another site's copy); without one, paste this site's copy.
      paster.fromKey(s.selectedId);
    } else if (mod && "i" === k) {
      e.preventDefault();
      runShortcut("structure");
    } else if ("escape" === k && e.shiftKey && s.selectedId) {
      // Shift+Esc: select the parent element.
      const r = tree.find(s.elements, s.selectedId);
      if (r && r.parent) {
        dispatch({ type: "SELECT", id: r.parent.id });
      }
    } else if ("escape" === k && ctxRef.current) {
      // Escape closes the right-click menu and keeps the selection.
      setCtx(null);
    } else if ("escape" === k) {
      setCtx(null);
      dispatch({ type: "SELECT", id: null });
    } else if (s.selectedId && e.altKey && ("arrowup" === k || "arrowdown" === k)) {
      e.preventDefault();
      actions.nudge(s.selectedId, "arrowup" === k ? -1 : 1);
    }
  }

  useEffect(() => {
    const h = (e) => onKey(e);
    window.addEventListener("keydown", h);
    const leave = (e) => {
      const behind = pageStash.current && pageStash.current.state.dirty;
      const unsaved = stateRef.current.dirty || stateRef.current.kitDirty || behind;
      if (!leavingRef.current && unsaved) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);

  /* ---------------- render ---------------- */

  const selected = state.selectedId ? tree.find(state.elements, state.selectedId) : null;
  const p = config.post || {};
  const published = "publish" === state.status;
  // A deleted or undone selection falls back to the widget list.
  const panel = "element" === state.panel && !selected ? "widgets" : state.panel;
  let panelTitle = __("Widgets", "blueprint-builder");
  if ("element" === panel) {
    /* translators: %s: element name */
    panelTitle = sprintf(__("Edit %s", "blueprint-builder"), titleOf(selected.el));
  } else if ("site" === panel) {
    panelTitle = __("Site Settings", "blueprint-builder");
  } else if ("page" === panel) {
    panelTitle = __("Page Settings", "blueprint-builder");
  } else if ("history" === panel) {
    panelTitle = __("History", "blueprint-builder");
  } else if ("notes" === panel) {
    panelTitle = __("Notes", "blueprint-builder");
  } else if ("a11y" === panel) {
    panelTitle = __("Accessibility check", "blueprint-builder");
  }
  const openNotes = notes.filter((n) => !n.resolved).length;
  const ctxFound = ctx ? tree.find(state.elements, ctx.id) : null;
  const ctxEl = ctxFound ? ctxFound.el : null;

  // The selected section or Box, which the library preview can replace (its name), or ''.
  function replaceableLabel() {
    const r =
      state.selectedId && !CONTENT_ONLY ? tree.find(state.elements, state.selectedId) : null;
    if (
      !r ||
      !("section" === r.el.elType || "container" === r.el.elType) ||
      (r.parent && "component" === r.parent.widgetType)
    ) {
      return "";
    }
    return elementLabel(r.el);
  }

  function canBeComponent(id) {
    if (!config.components) {
      return false; // Oculus has none.
    }
    const r = tree.find(state.elements, id);
    if (!r || "component" === (config.post || {}).templateType) {
      return false;
    }
    // Not a column, and not a slot Box of a component.
    return "column" !== r.el.elType && !isItemBox(r.parent);
  }

  /* The ribbon toolbar: tabs of commands, built from the same actions as the palette. */
  function ribbonProps() {
    const sel = state.selectedId;
    const isTpl = !!p.templateType;
    // The footer of the site isn't there for someone who may edit only an exhibit.
    const noPart = (id) =>
      !!plainData && plainData.inExhibit && !plainData.every.some((x) => x.id === id);
    const canKit = config.canEditKit !== false && !CONTENT_ONLY;
    const site = (title) => () => {
      if (stylebook) {
        setStylebook(false);
      }
      dispatch({ type: "SET_PANEL", panel: "site" });
      togglePanel(true);
      openSection(title);
    };
    const panelBtn = (name) => () => {
      dispatch({ type: "SET_PANEL", panel: name });
      togglePanel(true);
    };
    const publishLabel = published
      ? __("Update", "blueprint-builder")
      : p.canPublish
        ? __("Publish", "blueprint-builder")
        : __("Submit for review", "blueprint-builder");
    // On a live page, "Save draft" keeps a working copy; Update stays on while there is one to publish.
    const draftsOn = safety.draftsOn(state.status);
    const updateOff = state.saving || (published && !state.dirty && !safety.hasDraft);
    const L = {
      colors: __("Global colors", "blueprint-builder"),
      fonts: __("Global fonts", "blueprint-builder"),
      theme: __("Theme style", "blueprint-builder"),
      layout: __("Layout", "blueprint-builder"),
    };
    const tabs = [
      {
        id: "home",
        label: __("Home", "blueprint-builder"),
        groups: [
          {
            label: __("Clipboard", "blueprint-builder"),
            items: [
              {
                label: __("Paste", "blueprint-builder"),
                icon: "paste",
                big: true,
                tip: __(
                  "Paste (Ctrl+V). Pastes what you copied, on this page or another one.",
                  "blueprint-builder",
                ),
                run: () => actions.pasteFromClipboard(sel),
              },
              {
                label: __("Copy", "blueprint-builder"),
                icon: "copy",
                tip: __("Copy the selected element (Ctrl+C)", "blueprint-builder"),
                disabled: !sel,
                run: () => actions.copy(sel),
              },
              {
                label: __("Duplicate", "blueprint-builder"),
                icon: "dup",
                tip: __("Duplicate the selected element (Ctrl+D)", "blueprint-builder"),
                disabled: !sel,
                run: () => actions.duplicate(sel),
              },
              {
                label: __("Paste style", "blueprint-builder"),
                icon: "brush",
                tip: __(
                  "Paste style onto the selected element (Ctrl+Shift+V)",
                  "blueprint-builder",
                ),
                disabled: !sel,
                run: () => actions.pasteStyle(sel),
              },
            ],
          },
          {
            label: __("Edit", "blueprint-builder"),
            items: [
              {
                label: __("Undo", "blueprint-builder"),
                icon: "undo",
                tip: __("Undo (Ctrl+Z)", "blueprint-builder"),
                disabled: !state.past.length,
                run: () => dispatch({ type: "UNDO" }),
              },
              {
                label: __("Redo", "blueprint-builder"),
                icon: "redo",
                tip: __("Redo (Ctrl+Shift+Z)", "blueprint-builder"),
                disabled: !state.future.length,
                run: () => dispatch({ type: "REDO" }),
              },
              {
                label: __("Delete", "blueprint-builder"),
                icon: "trash",
                tip: __("Delete the selected element (Del)", "blueprint-builder"),
                disabled: !sel || CONTENT_ONLY || !!keptOf(sel),
                run: () => actions.remove(sel),
              },
            ],
          },
          {
            label: __("Add", "blueprint-builder"),
            items: [
              {
                label: __("Widgets", "blueprint-builder"),
                icon: "blocks",
                big: true,
                hidden: CONTENT_ONLY,
                active: "widgets" === panel,
                run: panelBtn("widgets"),
              },
              {
                label: __("Section", "blueprint-builder"),
                icon: "section",
                big: true,
                hidden: CONTENT_ONLY,
                tip: __("Add a section at the end of the page", "blueprint-builder"),
                run: () => actions.addSection(stateRef.current.elements.length, [100]),
              },
              {
                label: __("Library", "blueprint-builder"),
                icon: "folder",
                big: true,
                hidden: CONTENT_ONLY,
                tip: __("Templates, sections and blocks (Ctrl+Shift+L)", "blueprint-builder"),
                run: () => setLibraryAt(-1),
              },
            ],
          },
          {
            label: __("Find", "blueprint-builder"),
            items: [
              {
                label: __("Search & commands", "blueprint-builder"),
                icon: "search",
                big: true,
                tip: __("Search settings and commands (Ctrl+K)", "blueprint-builder"),
                run: () => setPalette(true),
              },
            ],
          },
          {
            label: __("Publish", "blueprint-builder"),
            items: [
              {
                label: state.saving ? __("Saving…", "blueprint-builder") : publishLabel,
                icon: "upload",
                // Oculus: on the bar, where an exhibit is published whole (S-3240).
                hidden: plain,
                big: true,
                disabled: updateOff,
                tip: published ? __("Make your changes live", "blueprint-builder") : undefined,
                run: () => save("publish"),
              },
              {
                label: __("Save draft", "blueprint-builder"),
                icon: "save",
                hidden: published && !draftsOn,
                disabled: state.saving,
                tip: draftsOn
                  ? __("Save draft without changing the live page (Ctrl+S)", "blueprint-builder")
                  : __("Save draft (Ctrl+S)", "blueprint-builder"),
                run: () => save("draft"),
              },
              {
                label: __("Discard draft", "blueprint-builder"),
                icon: "trash",
                hidden: !safety.hasDraft,
                disabled: state.saving,
                tip: __(
                  "Throw away the draft and go back to the live version",
                  "blueprint-builder",
                ),
                run: () => safety.discardDraft(),
              },
            ],
          },
        ],
      },
      {
        id: "view",
        label: __("View", "blueprint-builder"),
        groups: [
          {
            label: __("Show", "blueprint-builder"),
            items: [
              {
                label: __("Structure", "blueprint-builder"),
                icon: "tree",
                big: true,
                active: state.navigator,
                tip: __("Structure navigator (Ctrl+I)", "blueprint-builder"),
                run: () => dispatch({ type: "TOGGLE_NAVIGATOR" }),
              },
              {
                label: __("Outlines", "blueprint-builder"),
                icon: "dashed",
                active: outlines,
                tip: __("Dashed lines around every box and widget", "blueprint-builder"),
                run: () => setOutlines(!outlines),
              },
              {
                label: __("Wireframe", "blueprint-builder"),
                icon: "wire",
                active: wireframe,
                run: () => setWireframe(!wireframe),
              },
              {
                label: __("Style book", "blueprint-builder"),
                icon: "book",
                active: stylebook,
                hidden: !canKit,
                tip: __(
                  "Every color, font, button, preset and class on one page",
                  "blueprint-builder",
                ),
                run: () => setStylebook(!stylebook),
              },
            ],
          },
          {
            label: __("Workspace", "blueprint-builder"),
            items: [
              {
                label: __("Side panel", "blueprint-builder"),
                icon: "panel",
                big: true,
                active: panelOpen,
                tip: __("Show or hide the side panel (Ctrl+\\)", "blueprint-builder"),
                run: () => togglePanel(!panelOpen),
              },
              {
                label: __("Dark editor", "blueprint-builder"),
                icon: "moon",
                big: true,
                active: dark,
                run: () => setDark(!dark),
              },
              {
                label: __("Keyboard shortcuts", "blueprint-builder"),
                icon: "keyboard",
                tip: __("Every keyboard shortcut (Ctrl+?)", "blueprint-builder"),
                run: () => setShortcuts(true),
              },
            ],
          },
          {
            label: __("Preview", "blueprint-builder"),
            items: [
              {
                label: __("View page", "blueprint-builder"),
                icon: "external",
                big: true,
                hidden: !published,
                run: () => config.viewPage(p.id),
              },
            ],
          },
        ],
      },
      {
        id: "review",
        label: __("Review", "blueprint-builder"),
        groups: [
          {
            label: __("History", "blueprint-builder"),
            items: [
              {
                label: __("History", "blueprint-builder"),
                icon: "clock",
                big: true,
                active: "history" === panel,
                tip: __(
                  "Changes in this session and saved revisions (Ctrl+Shift+H)",
                  "blueprint-builder",
                ),
                run: panelBtn("history"),
              },
            ],
          },
          {
            label: __("Check", "blueprint-builder"),
            items: [
              {
                label: __("Accessibility", "blueprint-builder"),
                icon: "a11y",
                big: true,
                active: "a11y" === panel,
                tip: __("Check accessibility", "blueprint-builder"),
                run: panelBtn("a11y"),
              },
            ],
          },
        ],
      },
      {
        id: "page",
        label: isTpl
          ? __("Header and footer", "blueprint-builder")
          : __("Page", "blueprint-builder"),
        contextual: isTpl,
        hidden: CONTENT_ONLY,
        groups: [
          {
            label: __("Page", "blueprint-builder"),
            items: [
              {
                // Oculus: the canvas holds only the header or footer, so the way back is here.
                label: __("Back to the page", "blueprint-builder"),
                icon: "back",
                big: true,
                hidden: !docModeRef.current,
                run: () => window.BPBEditor.returnToPage(),
              },
              {
                label: __("Page title", "blueprint-builder"),
                icon: "gear",
                big: true,
                hidden: isTpl,
                active: "page" === panel,
                run: panelBtn("page"),
              },
            ],
          },
          {
            label: __("On every page", "blueprint-builder"),
            items: [
              {
                label: __("Header", "blueprint-builder"),
                icon: "layout",
                big: true,
                active: "header" === p.templateType,
                hidden: noPart("header"),
                run: () => window.BPBEditor.openTemplate("header"),
              },
              {
                label: __("Footer", "blueprint-builder"),
                icon: "layout",
                big: true,
                active: "footer" === p.templateType,
                hidden: noPart("footer"),
                run: () => window.BPBEditor.openTemplate("footer"),
              },
            ],
          },
          {
            label: __("ADA lock", "blueprint-builder"),
            items: [
              {
                label: config.locked
                  ? __("Locked", "blueprint-builder")
                  : __("Advanced design", "blueprint-builder"),
                icon: config.locked ? "lock" : "unlink",
                big: true,
                href: config.lockUrl,
                tip: config.locked
                  ? __(
                      "Colors come from the theme, and sizes from steps that read well. A system manager can turn on Advanced design in the site's settings.",
                      "blueprint-builder",
                    )
                  : __(
                      "Any color and size. Problems are warnings: check them before you publish.",
                      "blueprint-builder",
                    ),
              },
            ],
          },
          {
            label: __("Save & copy", "blueprint-builder"),
            items: [
              {
                label: __("Save as template", "blueprint-builder"),
                icon: "bookmark",
                big: true,
                hidden: !config.canSaveTemplates,
                tip: __("Save page as template", "blueprint-builder"),
                run: () => setSaveTpl({ type: "page", elements: stateRef.current.elements }),
              },
              {
                label: sprintf(
                  __("All %s", "blueprint-builder"),
                  p.typeLabelPlural || p.typeLabel || "",
                ),
                icon: "list",
                href: p.listUrl,
              },
            ],
          },
        ],
      },
      {
        id: "design",
        label: __("Design", "blueprint-builder"),
        hidden: !canKit,
        groups: [
          {
            label: __("Global", "blueprint-builder"),
            items: [
              {
                label: __("Colors", "blueprint-builder"),
                icon: "palette",
                big: true,
                tip: L.colors,
                run: site(L.colors),
              },
              {
                label: __("Fonts", "blueprint-builder"),
                icon: "fonts",
                big: true,
                tip: L.fonts,
                run: site(L.fonts),
              },
            ],
          },
          {
            label: __("Styles", "blueprint-builder"),
            items: [
              {
                label: L.theme,
                icon: "type",
                tip: __(
                  "Body text, links, headings, buttons, images and form fields",
                  "blueprint-builder",
                ),
                run: site(L.theme),
              },
              {
                label: __("Style presets", "blueprint-builder"),
                icon: "brush",
                tip: __("Presets are saved from an element's Style tab", "blueprint-builder"),
                run: () => setStylebook(true),
              },
            ],
          },
          {
            label: __("Layout", "blueprint-builder"),
            items: [
              {
                label: __("Content width", "blueprint-builder"),
                icon: "width",
                tip: __("Content width and space between widgets", "blueprint-builder"),
                run: site(L.layout),
              },
            ],
          },
          {
            label: __("Design system", "blueprint-builder"),
            items: [
              {
                label: __("Style book", "blueprint-builder"),
                icon: "book",
                big: true,
                active: stylebook,
                run: () => setStylebook(!stylebook),
              },
            ],
          },
        ],
      },
      {
        id: "site",
        label: __("Site", "blueprint-builder"),
        hidden: !canKit,
        groups: [
          // Oculus: the site's own parts and pages, in place of the WordPress screens.
          {
            label: __("Every page", "blueprint-builder"),
            items: [
              {
                label: __("Header", "blueprint-builder"),
                icon: "layout",
                big: true,
                active: "header" === p.templateType,
                hidden: noPart("header"),
                run: () => window.BPBEditor.openTemplate("header"),
              },
              {
                label: __("Footer", "blueprint-builder"),
                icon: "layout",
                big: true,
                active: "footer" === p.templateType,
                hidden: noPart("footer"),
                run: () => window.BPBEditor.openTemplate("footer"),
              },
            ],
          },
          {
            label: __("Pages", "blueprint-builder"),
            items: [
              {
                label: __("Open another page", "blueprint-builder"),
                icon: "search",
                big: true,
                run: () => setPalette(true),
              },
              {
                label: __("All pages", "blueprint-builder"),
                icon: "list",
                big: true,
                href: p.listUrl,
              },
            ],
          },
        ],
      },
    ];
    const devices = DEVICES.map((d) => ({
      id: d,
      label: sprintf(__("Preview on %s", "blueprint-builder"), DEVICE_LABELS[d] || d),
      short: (DEVICE_LABELS[d] || d).replace(/ \(.*\)$/, ""),
      active: state.device === d,
      run: () => dispatch({ type: "SET_DEVICE", device: d }),
    }));
    const buttons = (
      <>
        {(!published || draftsOn) && !wholeExhibit && (
          <Button
            variant="secondary"
            onClick={() => save("draft")}
            disabled={state.saving}
            title={
              draftsOn
                ? __("Save draft without changing the live page (Ctrl+S)", "blueprint-builder")
                : undefined
            }
          >
            {__("Save draft", "blueprint-builder")}
          </Button>
        )}
        {wholeExhibit ? (
          // An exhibit is published whole, in a window that says what of it isn't finished (S-3240).
          <Button variant="primary" onClick={() => openWindow("publish")}>
            {p.canPublish
              ? __("Publish", "blueprint-builder")
              : __("Submit for review", "blueprint-builder")}
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={() => save("publish")}
            disabled={updateOff}
            title={published ? __("Make your changes live", "blueprint-builder") : undefined}
          >
            {state.saving ? __("Saving…", "blueprint-builder") : publishLabel}
          </Button>
        )}
      </>
    );
    const right = (
      <>
        {safety.chip}
        {buttons}
      </>
    );
    const kindLabel = isTpl
      ? "header" === p.templateType
        ? __("Header", "blueprint-builder")
        : __("Footer", "blueprint-builder")
      : p.typeLabel || __("Page", "blueprint-builder");
    const statusLabel =
      {
        publish: __("Published", "blueprint-builder"),
        draft: __("Draft", "blueprint-builder"),
        pending: __("Pending review", "blueprint-builder"),
        future: __("Scheduled", "blueprint-builder"),
        private: __("Private", "blueprint-builder"),
      }[state.status] ||
      state.status ||
      "";
    return {
      tabs,
      devices,
      right,
      buttons,
      title: state.title || __("(no title)", "blueprint-builder"),
      kind: kindLabel,
      dirty: state.dirty,
      rendering,
      onSearch: () => setPalette(true),
      quick: [
        {
          label: __("Undo", "blueprint-builder"),
          tip: __("Undo (Ctrl+Z)", "blueprint-builder"),
          icon: "undo",
          disabled: !state.past.length,
          run: () => dispatch({ type: "UNDO" }),
        },
        {
          label: __("Redo", "blueprint-builder"),
          tip: __("Redo (Ctrl+Shift+Z)", "blueprint-builder"),
          icon: "redo",
          disabled: !state.future.length,
          run: () => dispatch({ type: "REDO" }),
        },
        {
          label: __("Save", "blueprint-builder"),
          tip:
            published && !draftsOn
              ? __("Update", "blueprint-builder")
              : __("Save draft (Ctrl+S)", "blueprint-builder"),
          icon: "save",
          disabled: state.saving || (published && !draftsOn && !state.dirty),
          run: () => save(published && !draftsOn ? "publish" : "draft"),
        },
      ],
      backstage: {
        title: state.title || __("(no title)", "blueprint-builder"),
        info: [
          [__("Type", "blueprint-builder"), kindLabel],
          [
            __("Status", "blueprint-builder"),
            statusLabel +
              (safety.hasDraft
                ? " · " + __("draft changes not live yet", "blueprint-builder")
                : "") +
              (state.dirty ? " · " + __("unsaved changes", "blueprint-builder") : ""),
          ],
          [
            __("Revisions", "blueprint-builder"),
            __("Every save is kept. Open History to compare or restore.", "blueprint-builder"),
          ],
        ],
        actions: [
          {
            label: state.saving ? __("Saving…", "blueprint-builder") : publishLabel,
            primary: true,
            disabled: updateOff,
            run: () => save("publish"),
          },
          {
            label: __("Save draft", "blueprint-builder"),
            hidden: published && !draftsOn,
            disabled: state.saving,
            run: () => save("draft"),
          },
          {
            label: __("Discard draft", "blueprint-builder"),
            hidden: !safety.hasDraft,
            disabled: state.saving,
            run: () => safety.discardDraft(),
          },
          { label: __("History and revisions", "blueprint-builder"), run: panelBtn("history") },
        ],
        items: [
          {
            label: __("View page", "blueprint-builder"),
            icon: "external",
            hidden: !published,
            run: () => config.viewPage(p.id),
          },
          {
            label: __("Save page as template", "blueprint-builder"),
            icon: "bookmark",
            hidden: !config.canSaveTemplates,
            run: () => setSaveTpl({ type: "page", elements: stateRef.current.elements }),
          },
          { divider: true },
          {
            label: __("Check accessibility", "blueprint-builder"),
            icon: "a11y",
            run: panelBtn("a11y"),
          },
          { divider: true },
          {
            label: sprintf(
              __("All %s", "blueprint-builder"),
              p.typeLabelPlural || p.typeLabel || "",
            ),
            icon: "list",
            href: p.listUrl,
          },
          { divider: true },
          { label: __("Exit to Pages", "blueprint-builder"), icon: "exit", href: config.dashboard },
        ],
      },
    };
  }

  /* ---------------- the screen as Oculus lays it out (S-2970, S-3240) ---------------- */

  /** One of an exhibit's own forms, over the page; what waits here is saved first. */
  const openWindow = (what) => {
    const show = (ok) => ok && config.exhibit.open(what);
    const go = () => (stateRef.current.dirty ? void save("draft").then(show) : show(true));
    if ("publish" !== what) {
      go();
      return;
    }
    // The page that is open is checked first, as before any publish (save, above).
    const canvas = stylebookRef.current ? null : canvasRef.current;
    runPublishCheck(canvas, stateRef.current.elements).then((issues) =>
      issues.length
        ? setCheckDlg({
            issues,
            status: "draft",
            blocked: issues.some((i) => i.stop),
            resolve: show,
          })
        : go(),
    );
  };

  const openTab = (next) => {
    if (inPart && "look" !== next) {
      const { page } = plainData;
      goTo("elements" === next ? page : page + "?tab=" + next);
      return;
    }
    if (!inPart && "look" === next && plainData.header) {
      goTo(plainData.header);
      return;
    }
    dispatch({ type: "SELECT", id: null });
    dispatch({ type: "SET_PANEL", panel: "widgets" });
    dispatch({ type: "SET_DEVICE", device: "desktop" });
    setTools(false);
    setTab(next);
  };
  // "Page settings", from the search for commands, are on the Pages tab.
  const tabNow = "page" === panel && !inPart ? "pages" : tab;
  const openTabRef = useRef(null);
  openTabRef.current = openTab;

  /** An element or a small arrangement of them, from the list: dropped beside something, or put at the end. */
  function dropTile(tile, targetId, where) {
    const add = pieceIn(tile);
    if (!add) {
      actions.dropNew(tile, targetId, where);
      return;
    }
    const { elements } = stateRef.current;
    const piece = pieceOf(add);
    if ("widget" === piece.elType) {
      const one = tree.cloneWithNewIds({ ...piece, elements: [] });
      setElements(placeWidget(elements, one, targetId, where), null, "Added " + titleOf(one));
      dispatch({ type: "SELECT", id: one.id });
      return;
    }
    // Over a section of several parts and none of them: beside its first or last.
    const top = targetId && tree.find(elements, targetId);
    const parts = top ? partsOf([top.path[0]]) : [];
    const beside =
      partOf(elements, targetId || null) || ("before" === where ? parts[0] : parts[parts.length - 1]);
    const made = addBeside(
      elements,
      beside && beside.id,
      piece,
      tree.uid,
      "before" === where ? "before" : "after",
    );
    setElements(made.elements, null, __("Added to the page", "blueprint-builder"));
    dispatch({ type: "SELECT", id: made.open });
  }
  const addTile = (tile) => {
    if ("section" === tile) {
      actions.addSection(stateRef.current.elements.length, [50, 50]);
    } else if (pieceIn(tile)) {
      dropTile(tile, null, "end");
    } else {
      actions.addWidget(tile);
    }
  };

  function plainBar() {
    const r = ribbonProps();
    const [undo, redo] = r.quick;
    return (
      <PlainBar
        plain={plainData}
        name={placeName}
        go={goTo}
        saved={safety.chip}
        buttons={r.buttons}
        undo={{ ...undo, label: t("builder.plain.undo") }}
        redo={{ ...redo, label: t("builder.plain.redo") }}
        device={state.device}
        setDevice={(device) => dispatch({ type: "SET_DEVICE", device })}
        visitor={visitor}
        setVisitor={(on) => {
          dispatch({ type: "SELECT", id: null });
          dispatch({ type: "SET_DEVICE", device: "desktop" });
          setVisitor(on);
        }}
      />
    );
  }

  /** The part that was clicked: on a page, the whole of it; in a header or footer, the element. */
  function plainPart() {
    const { elements, selectedId } = state;
    const r = selectedId ? tree.find(elements, selectedId) : null;
    if (!r) {
      return null;
    }
    const part = (!p.templateType && partOf(elements, selectedId)) || r.el;
    const whole = !p.templateType && partsOf(elements).some((x) => x.id === part.id);
    const siblings = r.parent ? r.parent.elements : elements;
    const move = (by) => ({
      label: t(by < 0 ? "builder.plain.up" : "builder.plain.down"),
      disabled: whole
        ? !canMove(elements, part.id, by) || isLocked(elements, part.id)
        : !siblings[r.index + by] || "column" === r.el.elType,
      run: () =>
        whole
          ? setElements(
              movePart(stateRef.current.elements, part.id, by, tree.uid),
              null,
              "Moved " + (partName(part) || titleOf(part)),
            )
          : actions.nudge(part.id, by),
    });
    const picture = pictureOf(part);
    const name = partName(part) || titleOf(part);
    const words = ["text-editor", "heading"];
    return (
      <PlainPart
        name={name}
        inside={part.id !== r.el.id && titleOf(r.el) !== name ? titleOf(r.el) : undefined}
        up={move(-1)}
        down={move(1)}
        copy={{ label: t("builder.plain.copy"), run: () => actions.duplicate(part.id) }}
        remove={{
          label: t("builder.plain.delete"),
          disabled: !!keptOf(part.id),
          run: () => actions.remove(part.id),
        }}
        side={photoSide(part)}
        turn={() =>
          setElements(
            tree.update(stateRef.current.elements, part.id, turned),
            null,
            "Moved the picture of " + name,
          )
        }
        picture={picture && ((picture.settings.image || {}).url || "")}
        change={() =>
          wp
            .media({ title: t("builder.plain.choose_photo"), multiple: false, selection: [] })
            .then(([image]) => {
              if (image) {
                dispatch({
                  type: "UPDATE_SETTINGS",
                  id: picture.id,
                  patch: photoChosen(image),
                });
              }
            })
        }
        source={
          // Its own panel, below, has it when the photo itself was clicked.
          picture && picture.id !== r.el.id && (picture.settings.image || {}).url ? (
            <MediaSource
              v={picture.settings.image}
              line
              onChange={(image) =>
                dispatch({ type: "UPDATE_SETTINGS", id: picture.id, patch: { image } })
              }
            />
          ) : null
        }
        typed={words.includes(r.el.widgetType) || !!photoSide(part)}
      />
    );
  }

  /** The look of the header or footer, with nothing in it clicked. */
  function plainLook() {
    const { elements } = state;
    const put = (next, label) => setElements(next, null, label);
    if ("header" === p.templateType) {
      return (
        <PlainHeader
          plain={plainData}
          elements={elements}
          setColor={(color) =>
            setElements(withColor(elements, color), "header-color", "Changed the header's color")
          }
          dropPicture={() => put(withPicture(elements, undefined), "Took the picture off")}
          pickPicture={() =>
            wp
              .media({ title: t("builder.plain.ground_picture"), multiple: false, selection: [] })
              .then(([image]) => {
                if (image) {
                  const ground = photoChosen(image).image;
                  put(withPicture(stateRef.current.elements, ground), "Changed the picture");
                }
              })
          }
          slides={() => {
            const there = elements
              .flatMap((x) => (x.elements || []).flatMap((c) => c.elements || []))
              .find((x) => "slides" === x.widgetType);
            if (there) {
              dispatch({ type: "SELECT", id: there.id });
              return;
            }
            const made = addAfter([], undefined, tree.newWidget("slides"), tree.uid);
            put([...made.elements, ...elements], "Added slides");
            dispatch({ type: "SELECT", id: made.open });
          }}
          show={(what, on) => put(withShown(elements, what, on, tree.uid), "Changed the header")}
          setHeight={(name) => put(withHeight(elements, name), "Changed the header's height")}
        />
      );
    }
    return (
        <PlainFooter
          plain={plainData}
          elements={elements}
          go={goTo}
          edit={(id) => {
            const r = tree.find(elements, id);
            const first = r && r.el.elements && r.el.elements[0];
            dispatch({ type: "SELECT", id: first ? first.id : id });
          }}
          earlier={(id) => put(columnEarlier(elements, id), "Moved a column")}
          addColumn={(id) => {
            const r = tree.find(elements, id);
            if (r && "section" === r.el.elType) {
              actions.addColumn(id);
              setTimeout(() => {
                const now = tree.find(stateRef.current.elements, id);
                const last = now && now.el.elements[now.el.elements.length - 1];
                if (last && !(last.elements || []).length) {
                  fillColumn(last.id);
                }
              }, 0);
            } else if (r) {
              const box = tree.newBox();
              put(
                tree.insert(elements, id, (r.el.elements || []).length, {
                  ...box,
                  elements: NEW_COLUMN().map(tree.cloneWithNewIds),
                }),
                "Added a column",
              );
            }
          }}
        />
    );
  }
  function fillColumn(id) {
    setElements(
      tree.update(stateRef.current.elements, id, (el) => ({
        ...el,
        elements: NEW_COLUMN().map(tree.cloneWithNewIds),
      })),
      null,
      "Added a column",
    );
  }

  const elementsHere = () => {
    const all = Object.values(config.widgets || {}).filter(
      (w) => (w.show || "section" === w.name) && fitsHere(w) && "column" !== w.name,
    );
    return (
      <PlainElements
        elements={inPart ? all.filter((w) => "section" !== w.name) : all}
        inPart={inPart}
        add={addTile}
        icon={(name) => <Icon name={name} size={20} />}
      />
    );
  };

  /** Everything the editor's other menus have, but for what has a place of its own here. */
  function plainTools() {
    const own = [
      __("Widgets", "blueprint-builder"),
      __("Header", "blueprint-builder"),
      __("Footer", "blueprint-builder"),
      __("Side panel", "blueprint-builder"),
      __("Dark editor", "blueprint-builder"),
      __("Page title", "blueprint-builder"),
      __("Undo", "blueprint-builder"),
      __("Redo", "blueprint-builder"),
    ];
    const groups = ribbonProps()
      .tabs.filter((one) => !one.contextual)
      .flatMap((one) => one.groups)
      .map((group) => ({
        ...group,
        items: group.items
          .filter((item) => !own.includes(item.label))
          .map((item) => ({
            ...item,
            run:
              item.run &&
              (() => {
                setTools(false);
                item.run();
              }),
          })),
      }));
    return (
      <>
        <h1>{t("builder.plain.more_tools")}</h1>
        <Screens
          device={state.device}
          setDevice={(device) => dispatch({ type: "SET_DEVICE", device })}
        />
        <PlainTools groups={groups} />
      </>
    );
  }

  function plainPanel() {
    const own = "element" === panel;
    const listed = "widgets" === panel || "page" === panel;
    const tab = tabNow;
    const { exhibit } = config;
    const moreTools = (
      <Opens
        title={t("builder.plain.more_tools")}
        what={t("builder.plain.more_tools_what")}
        run={() => setTools(true)}
      />
    );
    const back = (label, run) => (
      <button type="button" className="pl-text pl-back" onClick={run}>
        ‹ {label}
      </button>
    );
    const colors = exhibit ? (
      <Opens
        title={t("builder.plain.look_colors")}
        what={t("builder.plain.look_colors_what")}
        run={() => openWindow("look")}
      />
    ) : (
      <Opens
        title={t("builder.plain.look_colors")}
        what={t("builder.plain.look_theme")}
        run={() => goTo(plainData.theme)}
      />
    );
    const shown = () => {
      if (own) {
        return (
          <>
            {back(t(inPart ? "builder.plain.tab.look" : "builder.plain.el_back"), () =>
              openTab(inPart ? "look" : "elements"),
            )}
            {plainPart()}
            {(moreOpen || "desktop" !== state.device) && (
              // Some of these choices can be different on a phone.
              <Screens
                device={state.device}
                setDevice={(device) => dispatch({ type: "SET_DEVICE", device })}
              />
            )}
            <ElementPanel plain={!moreOpen} />
            <div className="pl-more">
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => {
                  if (moreOpen) {
                    dispatch({ type: "SET_DEVICE", device: "desktop" });
                  }
                  setMoreOpen(!moreOpen);
                }}
              >
                {t(moreOpen ? "builder.plain.less" : "builder.plain.more_part")}
              </button>
            </div>
          </>
        );
      }
      if (!listed) {
        return (
          <>
            {back(t("builder.plain.tools_back"), () => {
              dispatch({ type: "SET_PANEL", panel: "widgets" });
              setTools(true);
            })}
            <h1>{panelTitle}</h1>
            {"a11y" === panel && <A11yPanel canvas={() => canvasRef.current} />}
            {"history" === panel && historyPanel()}
            {"notes" === panel && (
              <NotesPanel
                notes={notes}
                setNotes={setNotes}
                canvasDoc={() => frameRef.current && frameRef.current.contentDocument}
              />
            )}
          </>
        );
      }
      if (tools) {
        return (
          <>
            {back(t("builder.plain.tab." + tab), () => setTools(false))}
            {plainTools()}
          </>
        );
      }
      if ("pages" === tab) {
        return (
          <>
            <h1>{t("builder.plain.tab.pages")}</h1>
            <PlainPages plain={plainData} go={goTo} say={sayError} />
            {exhibit && !exhibit.exhibitOnly && (
              <Opens title={t("builder.plain.pages_more")} run={() => openWindow("pages")} />
            )}
            <PlainPageSettings
              plain={plainData}
              title={state.title}
              setTitle={(title) => dispatch({ type: "SET_TITLE", title })}
              go={goTo}
              say={sayError}
            />
          </>
        );
      }
      if ("details" === tab && exhibit) {
        const line = (what) => (
          <Opens
            key={what}
            title={t("builder.plain.d." + what)}
            what={t("builder.plain.d." + what + "_what")}
            run={() => openWindow(what)}
          />
        );
        return (
          <>
            <h1>{t("builder.plain.tab.details")}</h1>
            <ExhibitDetails put={exhibit.details} />
            {["card", ...(exhibit.exhibitOnly ? [] : ["editors"]), "codes", "touch"].map(line)}
            {!exhibit.exhibitOnly && line("menu")}
          </>
        );
      }
      if ("look" === tab && !inPart) {
        // Shown with the site's own header: it has nothing here to change until it is given one.
        return (
          <div className="pl-part">
            <h1>{t("builder.plain.look_top")}</h1>
            <p>{t("builder.plain.look_none")}</p>
            <button type="button" className="pl-main" onClick={() => openWindow("header")}>
              {t("builder.plain.look_give")}
            </button>
            {colors}
          </div>
        );
      }
      if ("look" === tab) {
        const header = "header" === p.templateType;
        const other = header ? plainData.footer : plainData.header;
        return (
          <>
            {header && <p className="pl-help">{t("builder.plain.look_header")}</p>}
            {plainLook()}
            {header && (
              <Opens
                title={t(exhibit ? "builder.plain.menus" : "builder.plain.change_menu")}
                run={() => (exhibit ? openWindow("menus") : goTo(plainData.menus))}
              />
            )}
            {header && colors}
            {header && exhibit && (
              <Opens
                title={t("builder.plain.look_versions")}
                what={t("builder.plain.look_versions_what")}
                run={() => openWindow("header")}
              />
            )}
            {other && (
              <Opens
                title={t(header ? "builder.plain.look_footer" : "builder.plain.look_top")}
                run={() => goTo(other)}
              />
            )}
            <details className="pl-fold">
              <summary>
                {t(header ? "builder.plain.look_add" : "builder.plain.look_add_footer")}
              </summary>
              {elementsHere()}
            </details>
            {moreTools}
          </>
        );
      }
      return (
        <>
          <h1>{t("builder.plain.el_title")}</h1>
          <p className="pl-help">{t("builder.plain.el_how")}</p>
          {elementsHere()}
          {moreTools}
        </>
      );
    };
    return (
      <aside
        key="plain-panel"
        className="pl-panel"
        aria-label={own ? panelTitle : t("builder.plain.tab." + tab)}
      >
        {shown()}
      </aside>
    );
  }

  function historyPanel() {
    return (
      <HistoryPanel
        onRestore={(res) => {
          const made = setElements(
            res.elements || [],
            "restore-revision",
            __("Restored a revision", "blueprint-builder"),
          );
          if (!made) {
            return;
          }
          dispatch({
            type: "REPLACE_PAGE_SETTINGS",
            settings: res.page_settings || {},
            key: "restore-revision",
          });
          toast(__("Revision loaded. Save to make it live.", "blueprint-builder"), "success");
        }}
      />
    );
  }

  function paletteCommands() {
    const panelCmd = (label, panelName, icon, keys) => ({
      label,
      icon,
      keys,
      run: () => dispatch({ type: "SET_PANEL", panel: panelName }),
    });
    const list = [
      {
        label: published
          ? __("Update page", "blueprint-builder")
          : __("Publish page", "blueprint-builder"),
        icon: "bolt",
        run: () => (wholeExhibit ? openWindow("publish") : save("publish")),
        words: "save",
      },
      ...(published && !safety.draftsOn(state.status)
        ? []
        : [
            {
              label: __("Save draft", "blueprint-builder"),
              icon: "bolt",
              keys: "Ctrl+S",
              run: () => save("draft"),
            },
          ]),
      ...(safety.hasDraft
        ? [
            {
              label: __("Discard draft", "blueprint-builder"),
              icon: "trash",
              run: () => safety.discardDraft(),
              words: "revert live version",
            },
          ]
        : []),
      {
        label: __("Undo", "blueprint-builder"),
        icon: "undo",
        keys: "Ctrl+Z",
        run: () => dispatch({ type: "UNDO" }),
      },
      {
        label: __("Redo", "blueprint-builder"),
        icon: "redo",
        keys: "Ctrl+Shift+Z",
        run: () => dispatch({ type: "REDO" }),
      },
      {
        label: __("Add section", "blueprint-builder"),
        icon: "plus",
        run: () => actions.addSection(stateRef.current.elements.length, [100]),
        words: "new row",
      },
      {
        label: __("Open library", "blueprint-builder"),
        icon: "folder",
        run: () => setLibraryAt(-1),
        words: "templates blocks insert",
      },
      {
        label: dark
          ? __("Light editor", "blueprint-builder")
          : __("Dark editor", "blueprint-builder"),
        icon: "eye",
        run: () => setDark(!dark),
        words: "theme night mode",
      },
      {
        label: outlines
          ? __("Hide outlines", "blueprint-builder")
          : __("Show outlines", "blueprint-builder"),
        icon: "outlines",
        run: () => setOutlines(!outlines),
        words: "dashed lines boxes structure borders",
      },
      {
        label: wireframe
          ? __("Normal view", "blueprint-builder")
          : __("Wireframe view", "blueprint-builder"),
        icon: "widgets",
        run: () => setWireframe(!wireframe),
        words: "outline structure boxes",
      },
      ...(config.canSaveTemplates
        ? [
            {
              label: __("Save page as template", "blueprint-builder"),
              icon: "folder",
              run: () => setSaveTpl({ type: "page", elements: stateRef.current.elements }),
            },
          ]
        : []),
      panelCmd(__("Widgets", "blueprint-builder"), "widgets", "widgets"),
      panelCmd(__("History and revisions", "blueprint-builder"), "history", "history"),
      panelCmd(__("Page title", "blueprint-builder"), "page", "page"),
      {
        label: __("Check accessibility", "blueprint-builder"),
        icon: "check",
        run: () => dispatch({ type: "SET_PANEL", panel: "a11y" }),
        words: "a11y wcag contrast alt",
      },
      {
        label: __("Structure navigator", "blueprint-builder"),
        icon: "navigator",
        keys: "Ctrl+I",
        run: () => dispatch({ type: "TOGGLE_NAVIGATOR" }),
        words: "layers tree",
      },
      {
        label: __("Keyboard shortcuts", "blueprint-builder"),
        icon: "keyboard",
        keys: "Ctrl+?",
        run: () => setShortcuts(true),
        words: "keys hotkeys cheat sheet help",
      },
      ...DEVICES.map((d) => ({
        label: sprintf(__("Preview on %s", "blueprint-builder"), DEVICE_LABELS[d] || d),
        icon: d,
        run: () => dispatch({ type: "SET_DEVICE", device: d }),
        words: "device responsive",
      })),
      {
        label: __("View page", "blueprint-builder"),
        icon: "external2",
        run: () => config.viewPage(p.id),
      },
      {
        label: __("Exit to Pages", "blueprint-builder"),
        icon: "back",
        run: () => (window.location.href = config.dashboard),
      },
    ];
    const sel = stateRef.current.selectedId;
    if (sel) {
      list.unshift(
        {
          label: __("Duplicate selected", "blueprint-builder"),
          icon: "copy",
          keys: "Ctrl+D",
          run: () => actions.duplicate(sel),
        },
        {
          label: __("Copy selected", "blueprint-builder"),
          icon: "copy",
          keys: "Ctrl+C",
          run: () => actions.copy(sel),
        },
        {
          label: __("Paste style onto selected", "blueprint-builder"),
          icon: "copy",
          keys: "Ctrl+Shift+V",
          run: () => actions.pasteStyle(sel),
        },
        ...(keptOf(sel)
          ? []
          : [
              {
                label: __("Delete selected", "blueprint-builder"),
                icon: "trash",
                keys: "Del",
                run: () => actions.remove(sel),
              },
            ]),
      );
    }
    return list;
  }

  // The canvas's own document (Oculus): a page's title above its sections, or the header's or footer's place.
  const canvasHtml = useMemo(() => config.canvasHtmlFor(p, stateRef.current.title), [p.id]);
  useEffect(() => {
    const h1 =
      frameRef.current &&
      frameRef.current.contentDocument &&
      frameRef.current.contentDocument.getElementById("oculus-page-title");
    if (h1) {
      h1.textContent = state.title;
    }
  }, [state.title]);

  return (
    <StoreContext.Provider value={{ state, dispatch }}>
      <div className={"bpb-app bpb-device-" + state.device}>
        <a className="bpb-skip" href="#bpb-page">
          {__("Skip to the page", "blueprint-builder")}
        </a>
        {plain ? plainBar() : <Ribbon {...ribbonProps()} />}
        {plain && !visitor && (
          <PlainTabs
            tab={"element" === panel ? undefined : tabNow}
            open={openTab}
            details={!!config.exhibit}
          />
        )}
        <div className={"bpb-main" + (plain ? " pl-main-area" : "")}>
          {plain && !visitor && plainPanel()}
          {!plain && !panelOpen && (
            <button
              type="button"
              className="bpb-panel-show"
              onClick={() => togglePanel(true)}
              aria-label={__("Show panel", "blueprint-builder")}
            >
              <Icon name="chevronRight" size={16} />
              <span>{__("Show panel", "blueprint-builder")}</span>
            </button>
          )}
          {!plain && <aside
            key="panel"
            className={"bpb-panel" + (panelOpen ? "" : " is-collapsed")}
            aria-label={panelTitle}
            style={{ "--bpe-panel-w": panelW + "px" }}
          >
            <div className="bpb-panel__head">
              {"widgets" !== panel && (
                <button
                  type="button"
                  className="bpb-panel-widgets"
                  onClick={() => dispatch({ type: "SET_PANEL", panel: "widgets" })}
                  title={__("Back to the widget list", "blueprint-builder")}
                >
                  <Icon name="widgets" size={16} />
                  <span>{__("Widgets", "blueprint-builder")}</span>
                </button>
              )}
              <h1>{panelTitle}</h1>
              <button
                type="button"
                className="bpb-icon-btn bpb-panel__collapse"
                onClick={() => togglePanel(false)}
                aria-label={__("Hide panel", "blueprint-builder")}
                title={__("Hide panel", "blueprint-builder")}
              >
                <Icon name="chevronRight" size={16} />
              </button>
            </div>
            <div
              className="bpb-panel__grip"
              role="separator"
              aria-orientation="vertical"
              aria-label={__("Resize panel", "blueprint-builder")}
              aria-valuemin={PANEL_W.min}
              aria-valuemax={PANEL_W.max}
              aria-valuenow={panelW}
              tabIndex={0}
              onPointerDown={startPanelResize}
              onKeyDown={panelKey}
            />
            <div className="bpb-panel__body">
              {"widgets" === panel && <WidgetsPanel onAdd={actions.addWidget} />}
              {"element" === panel && <ElementPanel />}
              {"site" === panel && (
                <SiteSettingsPanel
                  onSave={saveKit}
                  stylebook={stylebook}
                  onStylebook={() => setStylebook(!stylebook)}
                />
              )}
              {"page" === panel && <PagePanel />}
              {"a11y" === panel && <A11yPanel canvas={() => canvasRef.current} />}
              {"notes" === panel && (
                <NotesPanel
                  notes={notes}
                  setNotes={setNotes}
                  canvasDoc={() => frameRef.current && frameRef.current.contentDocument}
                />
              )}
              {"history" === panel && historyPanel()}
            </div>
          </aside>}
          <main key="page" aria-label={__("The page being built", "blueprint-builder")} id="bpb-page" tabIndex="-1" className="bpb-stage" onClick={() => setCtx(null)}>
            {stylebook && (
              <div className="bpb-stylebook-bar" role="status">
                <Icon name="brush" size={16} />
                <span>
                  {__(
                    "Style book: your colors, type, buttons, presets and classes. Changes in Site Settings show here.",
                    "blueprint-builder",
                  )}
                </span>
                <Button
                  variant="primary"
                  className="bpb-btn--sm"
                  onClick={() => setStylebook(false)}
                >
                  {__("Back to page", "blueprint-builder")}
                </Button>
              </div>
            )}
            <DeviceStage
              device={state.device}
              desktopWidth={DESKTOP_WIDTH}
              desktopMin={TOP_BP + 1}
              onScale={(z) => (scaleRef.current = z)}
              changesOn={changesOn}
              setChangesOn={setChangesOn}
              changeCount={deviceChanges.length}
              panel={
                <DeviceChangesPanel
                  device={state.device}
                  onClose={() => setChangesOn(false)}
                  toast={toast}
                />
              }
            >
              <iframe
                key={p.id}
                ref={frameRef}
                title={__("Page preview", "blueprint-builder")}
                srcDoc={canvasHtml}
                className="bpb-frame"
              />
            </DeviceStage>
          </main>
          {state.navigator && !visitor && <Navigator actions={actions} toast={toast} />}
        </div>
        {ctx && (
          <ContextMenu
            key={ctx.id + ":" + ctx.x + ":" + ctx.y}
            x={ctx.x}
            y={ctx.y}
            /* translators: %s: element name */
            label={
              ctxEl
                ? sprintf(__("%s actions", "blueprint-builder"), titleOf(ctxEl))
                : __("Element actions", "blueprint-builder")
            }
            onClose={() => setCtx(null)}
            items={elementMenuItems({
              ctx,
              state,
              actions,
              dispatch,
              toast,
              config,
              contentOnly: CONTENT_ONLY,
              find: tree.find,
              canBeComponent,
              replace: (id) => setReplaceAt(id),
            })}
          />
        )}
        {safety.ui}
        {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
        {palette && (
          <CommandPalette
            onClose={() => setPalette(false)}
            onAddWidget={actions.addWidget}
            onInsert={
              CONTENT_ONLY
                ? null
                : (list) => actions.insertTemplate(list, -1, __("structure", "blueprint-builder"))
            }
            commands={paletteCommands()}
          />
        )}
        {null !== libraryAt && (
          <LibraryModal
            onClose={() => setLibraryAt(null)}
            onInsert={(list, title) => {
              actions.insertTemplate(list, libraryAt, title);
              setLibraryAt(null);
            }}
            replaceLabel={replaceableLabel()}
            onReplace={(list, title) => {
              const id = stateRef.current.selectedId;
              setLibraryAt(null);
              actions.replaceWith(id, list, title);
            }}
          />
        )}
        {replaceAt && (
          <LibraryModal
            mode="replace"
            onClose={() => setReplaceAt(null)}
            onInsert={(list, title) => {
              const id = replaceAt;
              setReplaceAt(null);
              actions.replaceWith(id, list, title);
            }}
          />
        )}
        {checkDlg && (
          <PublishCheckDialog
            issues={checkDlg.issues}
            blocked={checkDlg.blocked}
            label={
              published ? __("Update", "blueprint-builder") : __("Publish", "blueprint-builder")
            }
            onCancel={() => {
              checkDlg.resolve(false);
              setCheckDlg(null);
            }}
            onAnyway={() => {
              const dlg = checkDlg;
              setCheckDlg(null);
              doSave(dlg.status).then(dlg.resolve);
            }}
          />
        )}
        {saveTpl && (
          <SaveTemplateDialog
            type={saveTpl.type}
            elements={saveTpl.elements}
            onClose={() => setSaveTpl(null)}
            onSaved={() => {
              setSaveTpl(null);
              toast(__("Saved to your library", "blueprint-builder"), "success");
            }}
          />
        )}
        {leaveAsk && (
          <div
            className="bpb-leave"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bpb-leave-title"
          >
            <div className="bpb-leave__card">
              <h2 id="bpb-leave-title">{__("Save your changes?", "blueprint-builder")}</h2>
              <p>
                {sprintf(
                  __('Your changes to "%s" have not been saved.', "blueprint-builder"),
                  state.title || __("this header or footer", "blueprint-builder"),
                )}
              </p>
              <div className="bpb-leave__btns">
                <Button variant="primary" onClick={leaveSave} disabled={state.saving}>
                  {safety.draftsOn(state.status)
                    ? __("Save draft and go back", "blueprint-builder")
                    : __("Save and go back", "blueprint-builder")}
                </Button>
                <Button onClick={leaveDiscard}>{__("Discard", "blueprint-builder")}</Button>
                <Button variant="ghost" onClick={() => setLeaveAsk(null)}>
                  {__("Cancel", "blueprint-builder")}
                </Button>
              </div>
            </div>
          </div>
        )}
        {state.toast && (
          <div className={"bpb-toast bpb-toast--" + state.toast.kind} role="status">
            {state.toast.msg}
          </div>
        )}
      </div>
    </StoreContext.Provider>
  );
}

/** Where the admin shows an exhibit's name, description and days (S-3240). */
function ExhibitDetails({ put }) {
  const into = useRef(null);
  useEffect(() => put(into.current), []);
  return <div ref={into} className="pl-details" />;
}
