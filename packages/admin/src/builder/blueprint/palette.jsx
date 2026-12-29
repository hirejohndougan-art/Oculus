/**
 * Command palette (Ctrl/Cmd+K): add widgets, jump to elements on the page,
 * run editor commands and open other pages, all from the keyboard.
 */
import { wp } from "./wp";
import { config, useStore, titleOf, typeOf, settingsWithDefaults } from "./store";
import { Icon } from "./ui";
import * as tree from "./tree";
import { fitsHere } from "./panels";
import { elementsFor, describe } from "./shorthand";

const { useState, useEffect, useRef, useMemo } = wp.element;
const { __, sprintf } = wp.i18n;

function snippet(el) {
  const s = ("widget" === el.elType ? settingsWithDefaults(el) : el.settings) || {};
  const raw = s.title || s.text || s.editor || s._title || s.heading || s.button_text || "";
  return String(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** Loose match: every typed word must appear somewhere; earlier hits rank higher. */
function score(text, q) {
  if (!q) {
    return 1;
  }
  const t = text.toLowerCase();
  let total = 0;
  for (const w of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) {
      return 0;
    }
    total += 100 - Math.min(90, i);
  }
  return total;
}

export function CommandPalette({ onClose, commands, onAddWidget, onInsert }) {
  const { state, dispatch } = useStore();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [pages, setPages] = useState([]);
  const listRef = useRef(null);

  // Search pages and templates to jump to (debounced).
  useEffect(() => {
    if (q.trim().length < 2) {
      setPages([]);
      return undefined;
    }
    // Oculus: an answer to words typed before these is dropped.
    let live = true;
    const t = setTimeout(() => {
      wp.apiFetch({
        path: "/wp/v2/search?per_page=6&type=post&search=" + encodeURIComponent(q.trim()),
      })
        .then((res) => {
          // Only what has a builder to open: the search finds records too.
          if (live) {
            setPages((res || []).filter((r) => r.editUrl && r.id !== (config.post || {}).id));
          }
        })
        .catch(() => live && setPages([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const items = useMemo(() => {
    const out = [];
    commands.forEach((c) =>
      out.push({
        group: __("Commands", "blueprint-builder"),
        icon: c.icon || "bolt",
        label: c.label,
        hint: c.keys,
        run: c.run,
        text: c.label + " " + (c.words || ""),
      }),
    );
    tree.walk(state.elements, (el) => {
      const sn = snippet(el);
      const label = titleOf(el) + (sn ? " — " + sn : "");
      out.push({
        group: __("On this page", "blueprint-builder"),
        icon: (typeOf(el) || {}).icon || "box",
        label,
        run: () => dispatch({ type: "SELECT", id: el.id }),
        text: label + " " + ((el.settings || {})._css_id || ""),
      });
    });
    Object.values(config.widgets || {})
      .filter(
        (w) =>
          w.show &&
          fitsHere(w) &&
          ("widget" === w.type || "container" === w.name || "inner-section" === w.name),
      )
      .forEach((w) => {
        /* translators: %s: widget name */
        out.push({
          group: __("Add widget", "blueprint-builder"),
          icon: w.icon || "box",
          label: sprintf(__("Add %s", "blueprint-builder"), w.title),
          run: () => onAddWidget(w.name),
          text: w.title + " " + (w.keywords || []).join(" ") + " add",
        });
      });
    pages.forEach((p) =>
      out.push({
        group: __("Open", "blueprint-builder"),
        icon: "page",
        label: p.title || __("(no title)", "blueprint-builder"),
        hint: p.subtype,
        run: () => {
          window.location.href = p.editUrl; // Oculus: the page's own builder address.
        },
        text: p.title + " " + p.subtype,
        always: true,
      }),
    );
    return out;
  }, [commands, state.elements, pages]);

  // Structure shorthand, e.g. "section > heading + text + button*2".
  const shorthand = useMemo(() => {
    if (!onInsert || !/[>+*(]/.test(q)) {
      return null;
    }
    const els = elementsFor(q);
    return els
      ? {
          group: __("Build", "blueprint-builder"),
          icon: "plus",
          label: sprintf(
            __("Insert “%1$s” (%2$d elements)", "blueprint-builder"),
            q.trim(),
            describe(q),
          ),
          run: () => onInsert(elementsFor(q)),
          s: 9999,
        }
      : null;
  }, [q]);

  const shown = useMemo(() => {
    const list = items
      .map((it) => ({ ...it, s: it.always ? 0.5 : score(it.text, q) }))
      .filter((it) => it.s > 0);
    if (!q) {
      // Empty: commands and page elements only, widgets need a search.
      return list.filter((it) => it.group !== __("Add widget", "blueprint-builder")).slice(0, 40);
    }
    const order = {};
    list.forEach((it) => (order[it.group] = Math.max(order[it.group] || 0, it.s)));
    const groups = Object.keys(order).sort((a, b) => order[b] - order[a]);
    const sorted = list
      .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || b.s - a.s)
      .slice(0, 60);
    return shorthand ? [shorthand, ...sorted] : sorted;
  }, [items, q, shorthand]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const node = listRef.current && listRef.current.querySelector('[data-active="1"]');
    if (node) {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [active]);

  const run = (it) => {
    onClose();
    if (it) {
      it.run();
    }
  };
  const onKey = (e) => {
    if ("ArrowDown" === e.key) {
      e.preventDefault();
      setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if ("ArrowUp" === e.key) {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if ("Enter" === e.key) {
      e.preventDefault();
      run(shown[active]);
    } else if ("Escape" === e.key) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  let lastGroup = null;
  return (
    <div
      className="bpb-modal bpb-palette-wrap"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="bpb-palette"
        role="dialog"
        aria-modal="true"
        aria-label={__("Command palette", "blueprint-builder")}
      >
        <div className="bpb-palette__search">
          <Icon name="search" size={16} />
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={__("Type a command, a widget, or text on the page…", "blueprint-builder")}
            role="combobox"
            aria-expanded="true"
            aria-controls="bpb-palette-list"
            aria-activedescendant={shown[active] ? "bpb-pal-" + active : undefined}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="bpb-palette__list" id="bpb-palette-list" role="listbox" ref={listRef}>
          {!q && (
            <li className="bpb-palette__group" role="presentation">
              {__(
                "Tip: type a structure like “section > heading + text + button” to build it.",
                "blueprint-builder",
              )}
            </li>
          )}
          {shown.length ? (
            shown.map((it, i) => {
              const head = it.group !== lastGroup ? it.group : null;
              lastGroup = it.group;
              return [
                head && (
                  <li key={"g" + i} className="bpb-palette__group" role="presentation">
                    {head}
                  </li>
                ),
                <li
                  key={i}
                  id={"bpb-pal-" + i}
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active ? "1" : "0"}
                  className={"bpb-palette__item" + (i === active ? " is-active" : "")}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => run(it)}
                >
                  <Icon name={it.icon} size={15} />
                  <span className="bpb-palette__label">{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </li>,
              ];
            })
          ) : (
            <li className="bpb-palette__empty">{__("Nothing matches.", "blueprint-builder")}</li>
          )}
        </ul>
      </div>
    </div>
  );
}
