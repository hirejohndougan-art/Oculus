/**
 * The right-click menu: a real menu (menu / menuitem roles) that stays open
 * until something is chosen or the pointer goes down outside it, with arrow
 * keys, Home/End, type-ahead and keyboard-reachable submenus. Escape closes
 * the menu (or the open submenu) and keeps the element selected.
 */
import { keptIn, keptNow } from "./kept";
import { wp } from "./wp";
import { menuKeyAction, typeAhead } from "./menu-keys";

const { useState, useEffect, useRef, useLayoutEffect } = wp.element;

/**
 * @typedef {Object} MenuItem
 * @property {string}     label
 * @property {Function}   [run]    What it does. The menu closes afterwards.
 * @property {string}     [keys]   Shortcut shown next to it.
 * @property {boolean}    [danger]
 * @property {MenuItem[]} [sub]    A submenu.
 */

function itemsOf(menu) {
  return menu ? Array.from(menu.querySelectorAll(':scope > [role="menuitem"]')) : [];
}

function focusItem(el) {
  if (el) {
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }
}

/** Keep a fixed box on screen. */
function clampInto(node, x, y) {
  const r = node.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return {
    left: Math.max(4, Math.min(x, vw - r.width - 4)),
    top: Math.max(4, Math.min(y, vh - r.height - 4)),
  };
}

function MenuList({ items, label, x, y, onRun, onClose, onBack, autoFocus, depth, menuId }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [open, setOpen] = useState(null); // { index, x, y, focus }
  const typed = useRef({ text: "", t: 0 });
  const hoverTimer = useRef(0);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  useLayoutEffect(() => {
    if (ref.current) {
      setPos(clampInto(ref.current, x, y));
    }
  }, [x, y]);
  useEffect(() => {
    if (autoFocus) {
      focusItem(itemsOf(ref.current)[0]);
    }
  }, []);

  const openSub = (index, btn, focus) => {
    const r = btn.getBoundingClientRect();
    const menuR = ref.current.getBoundingClientRect();
    // To the right of the menu, or to the left; on a narrow screen, just below the item.
    const subW = 214;
    let x = menuR.right - 2;
    let y = r.top - 5;
    if (x + subW > window.innerWidth) {
      if (menuR.left - subW >= 4) {
        x = menuR.left - subW;
      } else {
        x = Math.max(4, menuR.left + 24);
        y = r.bottom + 2;
      }
    }
    setOpen({ index, x, y, focus });
  };
  const closeSub = (refocus) => {
    const was = open;
    setOpen(null);
    if (refocus && was) {
      focusItem(itemsOf(ref.current)[was.index]);
    }
  };

  const onKeyDown = (e) => {
    // The menu owns the keyboard while it has focus: editor shortcuts
    // (Delete, Escape deselecting…) must not run underneath it.
    e.stopPropagation();
    if (e.target.closest('[role="menu"]') !== ref.current) {
      return; // From a submenu: it handles its own keys.
    }
    const list = itemsOf(ref.current);
    const at = list.indexOf(document.activeElement);
    // A space while typing an item's name is part of the name.
    const typing = " " === e.key && typed.current.text && Date.now() - typed.current.t < 700;
    const act = typing
      ? "type"
      : menuKeyAction(e.key, {
          hasSub: at >= 0 && !!(items[at] && items[at].sub),
          isSub: depth > 0,
          mod: e.ctrlKey || e.metaKey || e.altKey,
        });
    if (!act) {
      return;
    }
    if ("tab" === act) {
      onClose(false);
      return;
    }
    e.preventDefault();
    if ("next" === act || "prev" === act || "first" === act || "last" === act) {
      let n = 0;
      if ("next" === act) {
        n = at < 0 ? 0 : (at + 1) % list.length;
      } else if ("prev" === act) {
        n = at <= 0 ? list.length - 1 : at - 1;
      } else if ("last" === act) {
        n = list.length - 1;
      }
      focusItem(list[n]);
    } else if ("open" === act) {
      openSub(at, list[at], true);
    } else if ("activate" === act) {
      if (list[at]) {
        list[at].click();
      }
    } else if ("back" === act) {
      onBack();
    } else if ("close" === act) {
      if (depth > 0) {
        onBack();
      } else {
        onClose(true);
      }
    } else if ("type" === act) {
      const now = Date.now();
      typed.current = {
        text: (now - typed.current.t > 700 ? "" : typed.current.text) + e.key.toLowerCase(),
        t: now,
      };
      const n = typeAhead(
        items.map((it) => it.label),
        typed.current.text,
        at,
      );
      if (n >= 0) {
        focusItem(list[n]);
      }
    }
  };

  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div
        ref={ref}
        id={menuId}
        className={"bpb-ctx" + (depth ? " bpb-ctx--sub" : "")}
        role="menu"
        aria-label={label}
        aria-orientation="vertical"
        style={pos}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => " " === e.key && e.preventDefault()}
      >
        {items.map((it, i) => {
          const subId = it.sub ? menuId + "-sub" + i : undefined;
          const isOpen = !!(open && open.index === i);
          return (
            <button
              key={it.label + i}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={
                (it.danger ? "is-danger" : "") +
                (it.sub ? " has-sub" : "") +
                (isOpen ? " is-open" : "")
              }
              aria-haspopup={it.sub ? "menu" : undefined}
              aria-expanded={it.sub ? isOpen : undefined}
              aria-controls={isOpen ? subId : undefined}
              aria-keyshortcuts={
                it.keys
                  ? it.keys
                      .replace(/Ctrl/g, "Control")
                      .replace(/Del$/, "Delete")
                      .replace(/Esc$/, "Escape")
                  : undefined
              }
              onMouseEnter={(e) => {
                focusItem(e.currentTarget);
                clearTimeout(hoverTimer.current);
                const btn = e.currentTarget;
                // A short pause first, so passing over an item on the way to another doesn't open or close a submenu.
                hoverTimer.current = setTimeout(() => {
                  if (it.sub) {
                    if (!isOpen && document.contains(btn)) {
                      openSub(i, btn, false);
                    }
                  } else {
                    setOpen(null);
                  }
                }, 180);
              }}
              onMouseLeave={() => clearTimeout(hoverTimer.current)}
              onClick={(e) => {
                if (it.sub) {
                  if (isOpen && 0 === e.detail) {
                    return; // Space/Enter already opened it.
                  }
                  if (isOpen) {
                    closeSub(false);
                  } else {
                    openSub(i, e.currentTarget, true);
                  }
                  return;
                }
                onRun(it);
              }}
            >
              <span>{it.label}</span>
              {it.keys && <kbd aria-hidden="true">{it.keys}</kbd>}
              {it.sub && (
                <span className="bpb-ctx__arrow" aria-hidden="true">
                  ›
                </span>
              )}
            </button>
          );
        })}
      </div>
      {open && items[open.index] && items[open.index].sub && (
        <MenuList
          key={open.index}
          items={items[open.index].sub}
          label={items[open.index].label}
          x={open.x}
          y={open.y}
          depth={depth + 1}
          menuId={menuId + "-sub" + open.index}
          autoFocus={open.focus}
          onRun={onRun}
          onClose={onClose}
          onBack={() => closeSub(true)}
        />
      )}
    </>
  );
}

/**
 * @param {Object}     props
 * @param {MenuItem[]} props.items
 * @param {number}     props.x       Where it opens (window coordinates).
 * @param {number}     props.y
 * @param {string}     props.label   Accessible name.
 * @param {Function}   props.onClose Close it (no selection change).
 */
export function ContextMenu({ items, x, y, label, onClose }) {
  const wrap = useRef(null);
  const back = useRef(null);
  useEffect(() => {
    back.current = document.activeElement;
    // A press anywhere outside closes the menu; moving the pointer away does not.
    const down = (e) => {
      if (wrap.current && !wrap.current.contains(e.target)) {
        onClose();
      }
    };
    // (A press on the canvas closes it too: canvas.js calls closeMenus.)
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, []);
  const close = (refocus) => {
    onClose();
    // Back to where keyboard focus was (the canvas, a Structure row…).
    const b = back.current;
    if (refocus && b && b.focus && document.contains(b) && b !== document.body) {
      setTimeout(() => {
        // Unless what was chosen moved focus on purpose (a dialog opened).
        const now = document.activeElement;
        if (!now || now === document.body) {
          focusItem(b);
        }
      }, 0);
    }
  };
  return (
    <div ref={wrap} className="bpb-ctx-wrap">
      <MenuList
        items={items}
        label={label}
        x={x}
        y={y}
        depth={0}
        menuId="bpb-ctx-menu"
        autoFocus
        onRun={(it) => {
          close(true);
          if (it.run) {
            it.run();
          }
        }}
        onClose={close}
        onBack={() => close(true)}
      />
    </div>
  );
}

/**
 * The items for an element's right-click menu.
 *
 * @param {Object} d
 * @param {Object}   d.ctx        { id } of the element.
 * @param {Object}   d.state      Editor state.
 * @param {Object}   d.actions    Editor actions.
 * @param {Function} d.dispatch
 * @param {Function} d.toast
 * @param {Object}   d.config
 * @param {boolean}  d.contentOnly
 * @param {Function} d.find       tree.find.
 * @param {Function} d.canBeComponent
 * @param {Function} d.replace    Open "Replace with…" for an id.
 * @return {MenuItem[]}
 */
export function elementMenuItems(d) {
  const { __, sprintf } = wp.i18n;
  const { ctx, state, actions, dispatch, toast, config, contentOnly, find } = d;
  const found = find(state.elements, ctx.id);
  const el = found ? found.el : null;
  const settings = (el && el.settings) || {};
  // What the page always keeps, or holds something it does (T-205d): no Delete, and no hiding.
  const kept = (x) => {
    const r = find(state.elements, x);
    return r ? keptIn(keptNow(config.post.kept, state.elements), r.el) : undefined;
  };
  if (state.multi.length > 1 && state.multi.includes(ctx.id)) {
    const n = state.multi.length;
    return [
      /* translators: %d: number of elements */
      {
        label: sprintf(__("Duplicate %d elements", "blueprint-builder"), n),
        run: () => state.multi.forEach((x) => actions.duplicate(x)),
        keys: "Ctrl+D",
      },
      {
        label: __("Paste style onto all", "blueprint-builder"),
        run: () => state.multi.forEach((x) => actions.pasteStyle(x)),
      },
      {
        label: __("Reset style of all", "blueprint-builder"),
        run: () => actions.resetStyle(state.multi),
      },
      {
        label: __("Clear selection", "blueprint-builder"),
        run: () => dispatch({ type: "SELECT", id: ctx.id }),
      },
      /* translators: %d: number of elements */
      ...(state.multi.some(kept)
        ? []
        : [
            {
              label: sprintf(__("Delete %d elements", "blueprint-builder"), n),
              run: () => actions.removeMany(state.multi),
              keys: "Del",
              danger: true,
            },
          ]),
    ];
  }
  const box = el && ("section" === el.elType || "container" === el.elType);
  const inSlot = !!(found && found.parent && "component" === found.parent.widgetType);
  const items = [
    { label: __("Edit", "blueprint-builder"), run: () => dispatch({ type: "SELECT", id: ctx.id }) },
    {
      label: __("Duplicate", "blueprint-builder"),
      run: () => actions.duplicate(ctx.id),
      keys: "Ctrl+D",
    },
    { label: __("Copy", "blueprint-builder"), run: () => actions.copy(ctx.id), keys: "Ctrl+C" },
    {
      label: __("Paste", "blueprint-builder"),
      run: () => actions.pasteFromClipboard(ctx.id),
      keys: "Ctrl+V",
    },
    {
      label: __("Paste special", "blueprint-builder"),
      sub: [
        {
          label: __("Paste content", "blueprint-builder"),
          run: () => actions.pasteParts(ctx.id, "content"),
        },
        {
          label: __("Paste style", "blueprint-builder"),
          run: () => actions.pasteStyle(ctx.id),
          keys: "Ctrl+Shift+V",
        },
        {
          label: __("Paste advanced settings", "blueprint-builder"),
          run: () => actions.pasteParts(ctx.id, "advanced"),
        },
        {
          label: __("Paste motion effects", "blueprint-builder"),
          run: () => actions.pasteParts(ctx.id, "motion"),
        },
      ],
    },
    ...(contentOnly
      ? []
      : [
          {
            label: __("Reset style", "blueprint-builder"),
            run: () => actions.resetStyle([ctx.id]),
          },
        ]),
    {
      label: __("Structure", "blueprint-builder"),
      run: () => dispatch({ type: "TOGGLE_NAVIGATOR" }),
      keys: "Ctrl+I",
    },
  ];
  if (config.canSaveTemplates && found && !found.parent) {
    items.push({
      label: __("Save as template", "blueprint-builder"),
      run: () => actions.saveAsTemplate(ctx.id),
    });
  }
  if (box && !contentOnly && !inSlot && !kept(ctx.id)) {
    items.push({ label: __("Replace with…", "blueprint-builder"), run: () => d.replace(ctx.id) });
  }
  if (el && ("widget" === el.elType || "container" === el.elType)) {
    items.push({
      label: __("Wrap in a Box", "blueprint-builder"),
      run: () => actions.wrap(ctx.id),
    });
  }
  if (el && "container" === el.elType && (el.elements || []).length) {
    items.push({
      label: __("Remove Box, keep contents", "blueprint-builder"),
      run: () => actions.unwrap(ctx.id),
    });
  }
  if (el && "column" !== el.elType && !contentOnly && !kept(ctx.id)) {
    const isDraft = "yes" === settings._draft;
    items.push({
      label: isDraft
        ? __("Show on the live site", "blueprint-builder")
        : __("Hide on the live site (draft)", "blueprint-builder"),
      run: () => {
        dispatch({
          type: "UPDATE_SETTINGS",
          id: ctx.id,
          patch: { _draft: isDraft ? undefined : "yes" },
        });
        toast(
          isDraft
            ? __("It will show on the live site again.", "blueprint-builder")
            : __("Draft: you still see it here, visitors won't.", "blueprint-builder"),
          "success",
        );
      },
    });
  }
  if (config.canEditKit && el && "column" !== el.elType) {
    const locked = "yes" === settings._locked;
    items.push({
      label: locked ? __("Unlock", "blueprint-builder") : __("Lock", "blueprint-builder"),
      run: () => actions.setLock(ctx.id, !locked),
    });
  }
  items.push({
    label: __("Select parent", "blueprint-builder"),
    keys: "Shift+Esc",
    run: () => {
      const r = find(state.elements, ctx.id);
      if (r && r.parent) {
        dispatch({ type: "SELECT", id: r.parent.id });
      }
    },
  });
  if (!kept(ctx.id)) {
    items.push({
      label: __("Delete", "blueprint-builder"),
      run: () => actions.remove(ctx.id),
      keys: "Del",
      danger: true,
    });
  }
  return items;
}
