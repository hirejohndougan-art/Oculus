/**
 * Keyboard shortcuts: the full list (shown in the cheat sheet, Ctrl+?) and
 * the matcher for the editor-wide keys added with it. Keys browsers keep for
 * themselves are avoided (Ctrl+P prints, Ctrl+N/T/W open and close windows),
 * and the notes at the bottom of the cheat sheet say where a browser may
 * still win.
 */
import { wp } from "./wp";
import { Icon } from "./ui";
import { shortcutId } from "./shortcut-keys";

const { useState, useEffect, useRef } = wp.element;
const { __ } = wp.i18n;

export { shortcutId as shortcutFor };

export const IS_MAC =
  "undefined" !== typeof navigator &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

/** "Ctrl+Shift+M" as the user's keyboard says it. */
export function keyLabel(keys) {
  if (!IS_MAC) {
    return keys;
  }
  return keys
    .replace(/Ctrl\+/g, "⌘")
    .replace(/Alt\+/g, "⌥")
    .replace(/Shift\+/g, "⇧")
    .replace(/Ctrl\/Shift/g, "⌘/⇧");
}

/** Every shortcut, in groups. Each row: [ what it does, keys… ]. */
export function shortcutGroups() {
  return [
    {
      title: __("General", "blueprint-builder"),
      rows: [
        [__("Save (keeps a draft on a live page)", "blueprint-builder"), "Ctrl+S"],
        [__("Search settings and commands", "blueprint-builder"), "Ctrl+K"],
        [__("Keyboard shortcuts (this list)", "blueprint-builder"), "Ctrl+?"],
        [__("Undo", "blueprint-builder"), "Ctrl+Z"],
        [__("Redo", "blueprint-builder"), "Ctrl+Shift+Z", "Ctrl+Y"],
      ],
    },
    {
      title: __("Elements", "blueprint-builder"),
      rows: [
        [__("Copy (also to other sites)", "blueprint-builder"), "Ctrl+C"],
        [__("Paste (from this site or another)", "blueprint-builder"), "Ctrl+V"],
        [__("Paste style", "blueprint-builder"), "Ctrl+Shift+V"],
        [__("Duplicate", "blueprint-builder"), "Ctrl+D"],
        [__("Delete", "blueprint-builder"), "Del", "Backspace"],
        [__("Move up or down", "blueprint-builder"), "Alt+↑", "Alt+↓"],
        [__("Select the parent", "blueprint-builder"), "Shift+Esc"],
        [__("Clear the selection", "blueprint-builder"), "Esc"],
        [
          __("Open the right-click menu", "blueprint-builder"),
          "Shift+F10",
          __("Menu key", "blueprint-builder"),
        ],
        [__("Type in the selected text on the canvas", "blueprint-builder"), "Enter"],
        [
          __("Add to the selection", "blueprint-builder"),
          __("Ctrl/Shift+click", "blueprint-builder"),
        ],
      ],
    },
    {
      title: __("View and panels", "blueprint-builder"),
      rows: [
        [__("Next device (desktop, tablet, mobile…)", "blueprint-builder"), "Ctrl+Shift+M"],
        [__("Show or hide the side panel", "blueprint-builder"), "Ctrl+\\"],
        [__("Open Structure (again to go back)", "blueprint-builder"), "Ctrl+I"],
        [__("Open History", "blueprint-builder"), "Ctrl+Shift+H"],
        [__("Open the library", "blueprint-builder"), "Ctrl+Shift+L"],
      ],
    },
    {
      title: __("Typing on the canvas", "blueprint-builder"),
      rows: [
        [__("Finish typing", "blueprint-builder"), "Esc"],
        [__("Bold, italic (rich text only)", "blueprint-builder"), "Ctrl+B", "Ctrl+I"],
      ],
    },
    {
      title: __("Structure panel", "blueprint-builder"),
      rows: [
        [__("Previous or next row", "blueprint-builder"), "↑", "↓"],
        [__("First or last row", "blueprint-builder"), "Home", "End"],
        [__("Collapse or expand", "blueprint-builder"), "←", "→"],
        [__("Rename", "blueprint-builder"), "F2"],
        [
          __("Move the element up, down, out or in", "blueprint-builder"),
          "Alt+↑",
          "Alt+↓",
          "Alt+←",
          "Alt+→",
        ],
      ],
    },
    {
      title: __("Menus", "blueprint-builder"),
      rows: [
        [__("Previous or next item", "blueprint-builder"), "↑", "↓"],
        [__("First or last item", "blueprint-builder"), "Home", "End"],
        [
          __("Jump to an item", "blueprint-builder"),
          __("Type its first letters", "blueprint-builder"),
        ],
        [__("Open a submenu, go back", "blueprint-builder"), "→", "←"],
        [__("Close the menu (keeps the selection)", "blueprint-builder"), "Esc"],
      ],
    },
    {
      title: __("Preview width and notes", "blueprint-builder"),
      rows: [
        [__("Canvas edge: narrower or wider", "blueprint-builder"), "←", "→", "Shift+←", "Shift+→"],
        [
          __("Canvas edge: back to the device width", "blueprint-builder"),
          __("Double-click", "blueprint-builder"),
          "Enter",
        ],
        [__("Add a note", "blueprint-builder"), "Ctrl+Enter"],
        [__("Mention someone in a note", "blueprint-builder"), "@", "↑", "↓", "Enter"],
      ],
    },
  ];
}

export function shortcutNotes() {
  return [
    __(
      "Shortcuts work while the editor has focus. With focus in the browser’s address bar or menus, the browser’s own shortcut runs instead.",
      "blueprint-builder",
    ),
    __(
      "Ctrl+P is left to the browser for printing, so the side panel uses Ctrl+\\ instead.",
      "blueprint-builder",
    ),
    __(
      "Firefox: Ctrl+Shift+M also opens Responsive Design Mode and Ctrl+Shift+H the history window when the page does not have focus. Click the canvas or the editor first.",
      "blueprint-builder",
    ),
    __(
      "Safari: Cmd+Shift+H can open your home page if the editor does not have focus.",
      "blueprint-builder",
    ),
    __("On a Mac, use Cmd instead of Ctrl and Option instead of Alt.", "blueprint-builder"),
    __(
      "Keyboards without a \\ key: use View › Side panel, or Ctrl+K and type “panel”.",
      "blueprint-builder",
    ),
  ];
}

export function ShortcutsDialog({ onClose }) {
  const [q, setQ] = useState("");
  const box = useRef(null);
  const back = useRef(null);
  useEffect(() => {
    back.current = document.activeElement;
    const input = box.current && box.current.querySelector("input");
    if (input) {
      input.focus();
    }
    return () => {
      const b = back.current;
      if (b && b.focus && document.contains(b)) {
        b.focus();
      }
    };
  }, []);
  const onKeyDown = (e) => {
    if ("Escape" === e.key) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    // Ctrl+? again closes it.
    if ("shortcuts" === shortcutId(e)) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if ("Tab" === e.key && box.current) {
      // Keep focus inside the dialog.
      const f = Array.from(box.current.querySelectorAll('input, button, [tabindex="0"]'));
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    // Typing in the filter must not trigger editor shortcuts.
    e.stopPropagation();
  };
  const query = q.trim().toLowerCase();
  const groups = shortcutGroups()
    .map((g) => ({
      ...g,
      rows: g.rows.filter(
        (r) =>
          !query ||
          r.join(" ").toLowerCase().includes(query) ||
          g.title.toLowerCase().includes(query),
      ),
    }))
    .filter((g) => g.rows.length);
  return (
    <div
      className="bpb-modal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="bpb-modal__box bpb-shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bpb-shortcuts-title"
        ref={box}
        onKeyDown={onKeyDown}
      >
        <div className="bpb-modal__head">
          <h2 id="bpb-shortcuts-title">{__("Keyboard shortcuts", "blueprint-builder")}</h2>
          <input
            type="search"
            className="bpb-input bpb-shortcuts__search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={__("Filter…", "blueprint-builder")}
            aria-label={__("Filter shortcuts", "blueprint-builder")}
          />
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={onClose}
            aria-label={__("Close", "blueprint-builder")}
          >
            <Icon name="close" />
          </button>
        </div>
        <div
          className="bpb-modal__body bpb-shortcuts__body"
          tabIndex="0"
          aria-label={__("Shortcut list", "blueprint-builder")}
        >
          {!groups.length && (
            <p className="bpb-empty-note">{__("No shortcut matches.", "blueprint-builder")}</p>
          )}
          <div className="bpb-shortcuts__cols">
            {groups.map((g) => (
              <section key={g.title} className="bpb-shortcuts__group" aria-label={g.title}>
                <h3>{g.title}</h3>
                <dl>
                  {g.rows.map(([what, ...keys]) => (
                    <div key={what} className="bpb-shortcuts__row">
                      <dt>{what}</dt>
                      <dd>
                        {keys.map((k, i) => (
                          <span key={i}>
                            {i > 0 && (
                              <span className="bpb-shortcuts__or">
                                {" "}
                                {__("or", "blueprint-builder")}{" "}
                              </span>
                            )}
                            <kbd>{keyLabel(k)}</kbd>
                          </span>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <section className="bpb-shortcuts__notes" aria-labelledby="bpb-shortcuts-notes">
            <h3 id="bpb-shortcuts-notes">{__("Browser and system notes", "blueprint-builder")}</h3>
            <ul>
              {shortcutNotes().map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
