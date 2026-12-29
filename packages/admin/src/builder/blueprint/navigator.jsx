/**
 * Structure panel (the Navigator): the page as a tree. Collapse, search,
 * Ctrl/Shift multi-select, drag to reorder and to move elements into and out
 * of containers (with the canvas's nesting rules), Alt+arrow keys as the
 * keyboard way to move, double-click or F2 to rename, and an eye to hide an
 * element in the editor only.
 */
import { wp } from "./wp";
import { CONTENT_ONLY, config, useStore, typeOf, titleOf, nestedInfo } from "./store";
import { itemOf, hiddenLayouts } from "./nested";
import { Icon } from "./ui";
import * as tree from "./tree";
import { keptNow } from "./kept";
import { canDrop, resolveDrop, zoneAt, isNoop, keyboardMove, positionOf } from "./tree-moves";
import { useEditorHidden, setEditorHidden, showAllInEditor } from "./editor-hidden";

const { useState, useRef, useEffect } = wp.element;
const { __, sprintf } = wp.i18n;

const DRAG_START_PX = 4;
const EDGE_PX = 36;
const EXPAND_MS = 700;

/**
 * The element's name: its custom name (Structure panel › Rename), the item it
 * holds (the Box of a tab, accordion item or off-canvas panel), or its type.
 * Never shown on the live page.
 */
export function elementLabel(el, parent) {
  const custom =
    el && el.settings && "string" === typeof el.settings._title ? el.settings._title.trim() : "";
  if (custom) {
    return custom;
  }
  const info =
    el && "container" === el.elType && parent && "widget" === parent.elType
      ? nestedInfo(parent)
      : null;
  const item = info ? itemOf(el, parent, info.cfg, info.defaults) : null;
  if (item) {
    if (info.cfg.single) {
      return __("Panel content", "blueprint-builder");
    }
    const title = String(item.title || "")
      .replace(/<[^>]+>/g, "")
      .trim();
    /* translators: 1: item number, 2: item title */
    const fmt =
      "tabs" === parent.widgetType
        ? __("Tab %1$d: %2$s", "blueprint-builder")
        : __("Item %1$d: %2$s", "blueprint-builder");
    return title
      ? sprintf(fmt, item.index + 1, title)
      : sprintf(
          "tabs" === parent.widgetType
            ? __("Tab %d", "blueprint-builder")
            : __("Item %d", "blueprint-builder"),
          item.index + 1,
        );
  }
  return titleOf(el);
}

/** Devices this element is set to hide on (Advanced › Responsive). */
function hiddenDevices(el) {
  const s = (el && el.settings) || {};
  return Object.keys(s)
    .filter((k) => 0 === k.indexOf("_hide_") && "note" !== k.slice(6) && s[k] && "" !== s[k])
    .map((k) => k.slice(6));
}

const DEVICE_NAMES = () => ({
  desktop: __("Desktop", "blueprint-builder"),
  widescreen: __("Widescreen", "blueprint-builder"),
  laptop: __("Laptop", "blueprint-builder"),
  tablet_extra: __("Tablet (landscape)", "blueprint-builder"),
  tablet: __("Tablet", "blueprint-builder"),
  mobile_extra: __("Mobile (landscape)", "blueprint-builder"),
  mobile: __("Mobile", "blueprint-builder"),
});

export function Navigator({ actions, toast }) {
  const { state, dispatch } = useStore();
  const [closed, setClosed] = useState({});
  const [nq, setNq] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [draft, setDraft] = useState("");
  const [drag, setDrag] = useState(null); // { id, targetId, where, x, y }
  const [said, setSaid] = useState("");
  const hidden = useEditorHidden();
  const navRef = useRef(null);
  const listRef = useRef(null);
  const pending = useRef(null); // { id, focus, announce } after a move
  const dragRef = useRef(null);
  const suppressClick = useRef(0);
  const fns = useRef({});
  const stable = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const canMove = !CONTENT_ONLY && !!actions;

  const query = nq.trim().toLowerCase();
  const text = (el) => {
    const s = el.settings || {};
    return (
      titleOf(el) +
      " " +
      (s._title || "") +
      " " +
      String(s.title || s.text || s.editor || "").replace(/<[^>]+>/g, " ") +
      " " +
      (s._css_id || s._element_id || "") +
      " " +
      (s._css_classes || "")
    ).toLowerCase();
  };
  const kept = keptNow(config.post.kept, state.elements);
  const rows = [];
  const walk = (els, depth, parent, dimmed) => {
    els.forEach((el) => {
      // Item layouts a Tabs/Accordion/Toggle keeps while it shows text are not on the page: not listed.
      const ni = "widget" === el.elType ? nestedInfo(el) : null;
      const hasKids =
        !!(el.elements && el.elements.length) && !(ni && hiddenLayouts(el, ni.cfg, ni.defaults));
      const isHidden = hidden.has(el.id);
      if (query) {
        if (text(el).includes(query)) {
          rows.push({ el, depth: 0, hasKids: false, parent, dimmed: dimmed || isHidden });
        }
        if (hasKids) {
          walk(el.elements, depth + 1, el, dimmed || isHidden);
        }
        return;
      }
      rows.push({ el, depth, hasKids, parent, dimmed: dimmed || isHidden });
      if (hasKids && !closed[el.id]) {
        walk(el.elements, depth + 1, el, dimmed || isHidden);
      }
    });
  };
  walk(state.elements, 0, null, false);

  const withKids = () => {
    const out = {};
    tree.walk(state.elements, (el) => {
      if (el.elements && el.elements.length) {
        out[el.id] = true;
      }
    });
    return out;
  };
  const openPath = (id) => {
    const r = tree.find(stateRef.current.elements, id);
    if (!r) {
      return;
    }
    const shut = r.path.slice(0, -1).filter((p) => closed[p.id]);
    if (shut.length) {
      setClosed((c) => {
        const n = { ...c };
        shut.forEach((p) => delete n[p.id]);
        return n;
      });
    }
  };
  const labelBtn = (id) =>
    navRef.current &&
    navRef.current.querySelector('.bpb-navigator__row[data-id="' + id + '"] .bpb-navigator__label');

  // Selecting on the canvas opens the tree down to the element and brings it into view.
  useEffect(() => {
    if (!state.selectedId) {
      return;
    }
    openPath(state.selectedId);
    const t = setTimeout(() => {
      const b = labelBtn(state.selectedId);
      if (b && b.scrollIntoView) {
        b.scrollIntoView({ block: "nearest" });
      }
    }, 0);
    return () => clearTimeout(t);
  }, [state.selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // After a move: open the way to the element, keep focus on it and say where it went.
  useEffect(() => {
    const p = pending.current;
    if (!p) {
      return;
    }
    pending.current = null;
    openPath(p.id);
    const pos = positionOf(state.elements, p.id);
    const r = tree.find(state.elements, p.id);
    if (pos && r) {
      /* translators: 1: element name, 2: its position, 3: number of elements there, 4: the container's name */
      setSaid(
        sprintf(
          __("%1$s moved: %2$d of %3$d in %4$s", "blueprint-builder"),
          elementLabel(r.el, r.parent),
          pos.index,
          pos.count,
          pos.parent
            ? elementLabel(pos.parent, (tree.find(state.elements, pos.parent.id) || {}).parent)
            : __("the page", "blueprint-builder"),
        ),
      );
    }
    if (p.focus) {
      setTimeout(() => {
        const b = labelBtn(p.id);
        if (b) {
          b.focus();
        }
      }, 0);
    }
  }, [state.elements]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (id, targetId, where, focus) => {
    const before = stateRef.current.elements;
    pending.current = { id, focus };
    actions.moveElement(id, targetId, where);
    // Nothing changed (e.g. a locked element): no announcement waits for a change.
    setTimeout(() => {
      if (pending.current && stateRef.current.elements === before) {
        pending.current = null;
      }
    }, 50);
  };

  /* ---------------- rename ---------------- */

  const startRename = (el) => {
    if (CONTENT_ONLY) {
      return;
    }
    setRenaming(el.id);
    setDraft((el.settings && el.settings._title) || "");
  };
  const commitRename = (keep) => {
    const id = renaming;
    setRenaming(null);
    if (!keep && id) {
      const r = tree.find(stateRef.current.elements, id);
      const name = draft.trim().slice(0, 80);
      const cur = (r && r.el.settings && r.el.settings._title) || "";
      if (r && name !== cur) {
        const next = tree.update(stateRef.current.elements, id, (el) => {
          const settings = { ...(el.settings || {}) };
          if (name) {
            settings._title = name;
          } else {
            delete settings._title;
          }
          return { ...el, settings };
        });
        /* translators: %s: element type, e.g. Heading */
        dispatch({
          type: "SET_ELEMENTS",
          elements: next,
          label: name
            ? sprintf(__("Renamed %s", "blueprint-builder"), titleOf(r.el))
            : sprintf(__("Removed the name of %s", "blueprint-builder"), titleOf(r.el)),
        });
      }
    }
    setTimeout(() => {
      const b = id && labelBtn(id);
      if (b) {
        b.focus();
      }
    }, 0);
  };

  /* ---------------- drag ---------------- */

  const targetAt = (x, y) => {
    const d = dragRef.current;
    const hit = navRef.current && navRef.current.ownerDocument.elementFromPoint(x, y);
    const row = hit && hit.closest ? hit.closest(".bpb-navigator__row[data-id]") : null;
    if (!row || !navRef.current.contains(row)) {
      return { targetId: null, where: null, row: null };
    }
    const id = row.getAttribute("data-id");
    const r = tree.find(stateRef.current.elements, id);
    if (!r || id === d.id) {
      return { targetId: id === d.id ? id : null, where: null, row };
    }
    const rect = row.getBoundingClientRect();
    const where = resolveDrop(
      stateRef.current.elements,
      d.id,
      id,
      zoneAt(r.el, y - rect.top, rect.height),
    );
    return { targetId: id, where, row };
  };

  const updateDrag = () => {
    const d = dragRef.current;
    if (!d || !d.started) {
      return;
    }
    const t = targetAt(d.x, d.y);
    // Hovering inside a collapsed container opens it after a moment.
    if (t.targetId && "inside" === t.where && closed[t.targetId]) {
      if (d.expandId !== t.targetId) {
        clearTimeout(d.expandTimer);
        d.expandId = t.targetId;
        d.expandTimer = setTimeout(() => {
          setClosed((c) => {
            const n = { ...c };
            delete n[t.targetId];
            return n;
          });
        }, EXPAND_MS);
      }
    } else if (d.expandId) {
      clearTimeout(d.expandTimer);
      d.expandId = null;
    }
    d.targetId = t.targetId;
    d.where = t.where;
    setDrag({ id: d.id, targetId: t.targetId, where: t.where });
  };

  const autoScroll = () => {
    const d = dragRef.current;
    if (!d || !d.started || !navRef.current) {
      return;
    }
    const nav = navRef.current;
    const rect = nav.getBoundingClientRect();
    const search = nav.querySelector(".bpb-navigator__search");
    const top = search ? search.getBoundingClientRect().bottom : rect.top;
    let dy = 0;
    if (d.y < top + EDGE_PX) {
      dy = -Math.ceil((top + EDGE_PX - d.y) / 3);
    } else if (d.y > rect.bottom - EDGE_PX) {
      dy = Math.ceil((d.y - (rect.bottom - EDGE_PX)) / 3);
    }
    if (dy) {
      const was = nav.scrollTop;
      nav.scrollTop = was + Math.max(-24, Math.min(24, dy));
      if (nav.scrollTop !== was) {
        updateDrag();
      }
    }
    d.raf = window.requestAnimationFrame(() => fns.current.autoScroll());
  };

  const endDrag = (drop) => {
    const d = dragRef.current;
    dragRef.current = null;
    removeListeners();
    if (!d) {
      return;
    }
    window.cancelAnimationFrame(d.raf);
    clearTimeout(d.expandTimer);
    setDrag(null);
    if (!d.started) {
      return;
    }
    suppressClick.current = Date.now();
    if (!drop || !d.targetId || d.targetId === d.id) {
      return;
    }
    const els = stateRef.current.elements;
    if (!d.where || !canDrop(els, d.id, d.targetId, d.where)) {
      if (toast) {
        toast(
          __(
            "That can't go there. Sections hold only columns, and widgets can't hold other elements.",
            "blueprint-builder",
          ),
          "info",
        );
      }
      return;
    }
    if (!isNoop(els, d.id, d.targetId, d.where)) {
      move(d.id, d.targetId, d.where, false);
    }
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) {
      return;
    }
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.started) {
      if (
        Math.abs(e.clientX - d.sx) < DRAG_START_PX &&
        Math.abs(e.clientY - d.sy) < DRAG_START_PX
      ) {
        return;
      }
      d.started = true;
      d.raf = window.requestAnimationFrame(() => fns.current.autoScroll());
    }
    e.preventDefault();
    updateDrag();
  };
  const onDragKey = (e) => {
    if ("Escape" === e.key) {
      e.preventDefault();
      e.stopPropagation();
      endDrag(false);
    }
  };

  // The window listeners stay the same functions for the whole life of the panel and call the latest handlers.
  fns.current = { autoScroll, endDrag, onPointerMove, onDragKey };
  if (!stable.current) {
    stable.current = {
      move: (e) => fns.current.onPointerMove(e),
      up: () => fns.current.endDrag(true),
      cancel: () => fns.current.endDrag(false),
      key: (e) => fns.current.onDragKey(e),
    };
  }
  function removeListeners() {
    window.removeEventListener("pointermove", stable.current.move);
    window.removeEventListener("pointerup", stable.current.up);
    window.removeEventListener("pointercancel", stable.current.cancel);
    window.removeEventListener("keydown", stable.current.key, true);
  }

  const startDrag = (e, el) => {
    if (
      !canMove ||
      query ||
      renaming ||
      0 !== e.button ||
      // Oculus: a finger on a row scrolls the list; it drags by the row's icon.
      ("touch" === e.pointerType &&
        !(e.target.closest && e.target.closest(".bpb-navigator__label > .bpb-ui-icon"))) ||
      (e.target.closest && e.target.closest(".bpb-navigator__caret, .bpb-navigator__eye, input"))
    ) {
      return;
    }
    dragRef.current = {
      id: el.id,
      sx: e.clientX,
      sy: e.clientY,
      x: e.clientX,
      y: e.clientY,
      started: false,
    };
    window.addEventListener("pointermove", stable.current.move);
    window.addEventListener("pointerup", stable.current.up);
    window.addEventListener("pointercancel", stable.current.cancel);
    window.addEventListener("keydown", stable.current.key, true);
  };
  useEffect(
    () => () => {
      // The panel closed in the middle of a drag.
      const d = dragRef.current;
      if (d) {
        window.cancelAnimationFrame(d.raf);
        clearTimeout(d.expandTimer);
      }
      removeListeners();
    },
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- keyboard ---------------- */

  const focusRow = (from, delta) => {
    const list = Array.from(navRef.current.querySelectorAll(".bpb-navigator__label"));
    const i = list.indexOf(from);
    const n =
      "home" === delta ? list[0] : "end" === delta ? list[list.length - 1] : list[i + delta];
    if (n) {
      n.focus();
    }
  };

  const onRowKey = (e, row) => {
    const { el, hasKids } = row;
    const label = elementLabel(el, row.parent);
    const k = e.key;
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^Arrow(Up|Down|Left|Right)$/.test(k)) {
      // Alt+arrows move the element; the canvas-wide shortcut must not run as well.
      e.preventDefault();
      e.stopPropagation();
      if (!canMove) {
        return;
      }
      const dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "out", ArrowRight: "in" }[k];
      const m = keyboardMove(stateRef.current.elements, el.id, dir);
      if (stateRef.current.selectedId !== el.id) {
        dispatch({ type: "SELECT", id: el.id });
      }
      if (!m) {
        /* translators: %s: element name */
        setSaid(sprintf(__("%s can't move that way.", "blueprint-builder"), label));
        return;
      }
      move(el.id, m.targetId, m.where, true);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) {
      return;
    }
    if ("F2" === k) {
      e.preventDefault();
      startRename(el);
    } else if ("ArrowDown" === k || "ArrowUp" === k) {
      e.preventDefault();
      focusRow(e.currentTarget, "ArrowDown" === k ? 1 : -1);
    } else if ("Home" === k || "End" === k) {
      e.preventDefault();
      focusRow(e.currentTarget, "Home" === k ? "home" : "end");
    } else if ("ArrowRight" === k && hasKids && closed[el.id]) {
      e.preventDefault();
      setClosed({ ...closed, [el.id]: false });
    } else if ("ArrowLeft" === k) {
      e.preventDefault();
      if (hasKids && !closed[el.id]) {
        setClosed({ ...closed, [el.id]: true });
      } else if (row.parent) {
        const b = labelBtn(row.parent.id);
        if (b) {
          b.focus();
        }
      }
    }
  };

  /* ---------------- render ---------------- */

  const names = DEVICE_NAMES();
  const dropRow = drag && drag.targetId && drag.where ? drag.targetId : null;
  const hiddenCount = Array.from(hidden).filter((id) => tree.find(state.elements, id)).length;
  const anyKids = state.elements.some((el) => el.elements && el.elements.length);

  return (
    <div ref={navRef} className={"bpb-navigator" + (drag ? " is-dragging" : "")}>
      <div className="bpb-navigator__head">
        <strong id="bpb-nav-title">{__("Structure", "blueprint-builder")}</strong>
        <span className="bpb-navigator__tools">
          {hiddenCount > 0 && (
            <button
              type="button"
              className="bpb-link-btn bpb-navigator__showall"
              onClick={showAllInEditor}
              title={__("Show every element you hid in the editor", "blueprint-builder")}
            >
              {/* translators: %d: number of elements hidden in the editor */}
              {sprintf(__("Show all (%d)", "blueprint-builder"), hiddenCount)}
            </button>
          )}
          <button
            type="button"
            className="bpb-icon-btn"
            disabled={!anyKids}
            onClick={() => setClosed({})}
            aria-label={__("Expand all", "blueprint-builder")}
            title={__("Expand all", "blueprint-builder")}
          >
            <Icon name="expandAll" size={14} />
          </button>
          <button
            type="button"
            className="bpb-icon-btn"
            disabled={!anyKids}
            onClick={() => setClosed(withKids())}
            aria-label={__("Collapse all", "blueprint-builder")}
            title={__("Collapse all", "blueprint-builder")}
          >
            <Icon name="collapseAll" size={14} />
          </button>
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={() => dispatch({ type: "TOGGLE_NAVIGATOR" })}
            aria-label={__("Close", "blueprint-builder")}
          >
            <Icon name="close" size={14} />
          </button>
        </span>
      </div>
      <div className="bpb-navigator__search">
        <input
          type="search"
          className="bpb-input"
          value={nq}
          onChange={(e) => setNq(e.target.value)}
          placeholder={__("Find an element…", "blueprint-builder")}
          aria-label={__("Find an element", "blueprint-builder")}
        />
      </div>
      {query && !rows.length && (
        <p className="bpb-empty-note">{__("Nothing matches.", "blueprint-builder")}</p>
      )}
      <div className="bpb-navigator__tree">
        <ul
          ref={listRef}
          role="tree"
          aria-labelledby="bpb-nav-title"
          aria-describedby="bpb-nav-help"
        >
          {rows.map((row) => {
            const { el, depth, hasKids, dimmed } = row;
            const selected = state.selectedId === el.id;
            const isHidden = hidden.has(el.id);
            const custom = el.settings && el.settings._title;
            const devs = hiddenDevices(el);
            const isDraft = el.settings && "yes" === el.settings._draft;
            const isLockedEl = el.settings && "yes" === el.settings._locked;
            const keptEl = kept.find((k) => k.id === el.id);
            const cls = ["bpb-navigator__row"];
            if (selected) {
              cls.push("is-selected");
            }
            if (dimmed) {
              cls.push("is-hidden");
            }
            if (drag && drag.id === el.id) {
              cls.push("is-drag-source");
            }
            if (dropRow === el.id) {
              cls.push("is-drop-" + drag.where);
            }
            if (drag && drag.targetId === el.id && !drag.where && drag.id !== el.id) {
              cls.push("is-drop-no");
            }
            const name = elementLabel(el, row.parent);
            return (
              <li
                key={el.id}
                data-id={el.id}
                role="treeitem"
                aria-level={depth + 1}
                aria-selected={selected}
                aria-expanded={hasKids ? !closed[el.id] : undefined}
                className={cls.join(" ")}
                style={{
                  paddingLeft: 8 + depth * 14,
                  "--bpb-nav-indent": 8 + depth * 14 + 20 + "px",
                }}
                onPointerDown={(e) => startDrag(e, el)}
                onMouseEnter={() => !drag && dispatch({ type: "HOVER", id: el.id })}
                onMouseLeave={() => !drag && dispatch({ type: "HOVER", id: null })}
              >
                {hasKids ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="bpb-navigator__caret"
                    aria-label={
                      closed[el.id]
                        ? __("Expand", "blueprint-builder")
                        : __("Collapse", "blueprint-builder")
                    }
                    onClick={() => setClosed({ ...closed, [el.id]: !closed[el.id] })}
                  >
                    <Icon name={closed[el.id] ? "chevronRight" : "chevronDown"} size={12} />
                  </button>
                ) : (
                  <span className="bpb-navigator__caret" />
                )}
                {renaming === el.id ? (
                  <input
                    className="bpb-input bpb-navigator__rename"
                    value={draft}
                    maxLength={80}
                    placeholder={titleOf(el)}
                    /* translators: %s: element type, e.g. Heading */
                    aria-label={sprintf(
                      __("Name for this %s (shown only in the editor)", "blueprint-builder"),
                      titleOf(el),
                    )}
                    // eslint-disable-next-line jsx-a11y/no-autofocus
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commitRename(false)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if ("Enter" === e.key) {
                        e.preventDefault();
                        commitRename(false);
                      } else if ("Escape" === e.key) {
                        e.preventDefault();
                        commitRename(true);
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={
                      "bpb-navigator__label" +
                      (state.multi.includes(el.id) ? " is-multi" : "") +
                      (custom ? " has-name" : "")
                    }
                    title={custom ? name + " (" + titleOf(el) + ")" : undefined}
                    onClick={(e) => {
                      if (Date.now() - suppressClick.current < 300) {
                        return;
                      }
                      dispatch({
                        type: e.ctrlKey || e.metaKey || e.shiftKey ? "MULTI_TOGGLE" : "SELECT",
                        id: el.id,
                      });
                    }}
                    onDoubleClick={() => startRename(el)}
                    onKeyDown={(e) => onRowKey(e, row)}
                  >
                    <Icon name={(typeOf(el) || {}).icon || "box"} size={13} />
                    <span className="bpb-navigator__name">{name}</span>
                    {custom && (
                      <span className="screen-reader-text">{" (" + titleOf(el) + ")"}</span>
                    )}
                    {keptEl && !isLockedEl && (
                      <span className="bpb-navigator__badge" title={keptEl.why}>
                        <span aria-hidden="true">🔒</span>
                        <span className="screen-reader-text">{keptEl.why}</span>
                      </span>
                    )}
                    {isLockedEl && (
                      <span
                        className="bpb-navigator__badge"
                        title={__(
                          "Locked: it can't be moved, deleted or restyled until unlocked",
                          "blueprint-builder",
                        )}
                      >
                        🔒
                        <span className="screen-reader-text">
                          {__("locked", "blueprint-builder")}
                        </span>
                      </span>
                    )}
                    {isDraft && (
                      <span
                        className="bpb-navigator__badge is-draft"
                        title={__(
                          "Draft: hidden on the live site, still shown in the editor. Right-click › Show on the live site to publish it.",
                          "blueprint-builder",
                        )}
                      >
                        {__("draft", "blueprint-builder")}
                      </span>
                    )}
                    {devs.length > 0 && (
                      /* translators: %s: list of devices */
                      <span
                        className="bpb-navigator__badge is-devices"
                        title={sprintf(
                          __(
                            "Hidden on the live site on: %s. Shown faded in the editor (Advanced › Responsive).",
                            "blueprint-builder",
                          ),
                          devs.map((d) => names[d] || d).join(", "),
                        )}
                      >
                        {devs.slice(0, 3).map((d) => (
                          <Icon key={d} name={d} size={11} />
                        ))}
                        <span className="screen-reader-text">
                          {sprintf(
                            __("hidden on %s", "blueprint-builder"),
                            devs.map((d) => names[d] || d).join(", "),
                          )}
                        </span>
                      </span>
                    )}
                    {isHidden && (
                      <span className="screen-reader-text">
                        {__("hidden in the editor", "blueprint-builder")}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className={"bpb-navigator__eye" + (isHidden ? " is-on" : "")}
                  aria-pressed={isHidden}
                  /* translators: %s: element name */
                  aria-label={sprintf(__("Hide %s in the editor", "blueprint-builder"), name)}
                  title={
                    isHidden
                      ? __(
                          "Hidden in the editor only. Click to show it again. The live page is not affected.",
                          "blueprint-builder",
                        )
                      : __(
                          "Hide in the editor only, to get at what is behind it. The live page is not affected; nothing is saved.",
                          "blueprint-builder",
                        )
                  }
                  onClick={() => setEditorHidden(el.id, !isHidden)}
                >
                  <Icon name={isHidden ? "eyeOff" : "eye"} size={13} />
                </button>
              </li>
            );
          })}
        </ul>
        {drag && drag.where && drag.targetId && "inside" !== drag.where && (
          <DropLine listRef={listRef} id={drag.targetId} where={drag.where} />
        )}
      </div>
      {!rows.length && !query && (
        <p className="bpb-empty-note">{__("The page is empty.", "blueprint-builder")}</p>
      )}
      <p id="bpb-nav-help" className="bpb-navigator__hint">
        {canMove
          ? __(
              "Drag to move (on a touch screen, by the picture beside its name). Alt+arrow keys move the selected element (Alt+← out of its container, Alt+→ into the one above). Double-click or F2 to rename. The eye hides an element in the editor only.",
              "blueprint-builder",
            )
          : __("The eye hides an element in the editor only.", "blueprint-builder")}
      </p>
      <div className="screen-reader-text" role="status" aria-live="polite">
        {said}
      </div>
    </div>
  );
}

/** The line that shows where a dragged element will land. */
function DropLine({ listRef, id, where }) {
  const ul = listRef.current;
  const row = ul && ul.querySelector('.bpb-navigator__row[data-id="' + id + '"]');
  if (!row) {
    return null;
  }
  const indent = parseFloat(row.style.getPropertyValue("--bpb-nav-indent")) || 20;
  const top = row.offsetTop + ("after" === where ? row.offsetHeight : 0) - 1;
  return (
    <div
      className="bpb-navigator__drop"
      aria-hidden="true"
      data-where={where}
      style={{ top, left: indent }}
    />
  );
}
