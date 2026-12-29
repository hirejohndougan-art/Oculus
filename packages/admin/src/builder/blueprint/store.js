/**
 * Editor state: one reducer, with undo/redo history of the element tree.
 */
import { wp } from "./wp";
import * as tree from "./tree";
import { record, jumpTo as historyJump, kitCheckpoint, rebaseKit } from "./history";
import { syncTree } from "./nested";
import { withSources } from "./sources";

const { createContext, useContext } = wp.element;

export const config = window.BPB_CONFIG || {};

export const StoreContext = createContext(null);

/** Tabs, Accordion, Toggle and Off-Canvas in layout mode: their type's nesting config. */
export function nestedInfo(el) {
  const t = el && config.widgets ? config.widgets[el.widgetType] : null;
  return t && t.nested ? { cfg: t.nested, defaults: t.defaults || {} } : null;
}

/** Every layout-holding widget with exactly one Box per item (see nested.js). */
export function syncNested(elements) {
  return syncTree(elements, nestedInfo);
}

export function useStore() {
  return useContext(StoreContext);
}

export function initialState() {
  const kit = config.kit || {};
  return {
    elements: Array.isArray(config.elements) ? syncNested(config.elements) : [],
    selectedId: null,
    multi: [],
    hoverId: null,
    device: "desktop",
    panel: "widgets",
    tab: "content",
    dirty: false,
    saving: false,
    status: (config.post && config.post.status) || "draft",
    title: (config.post && config.post.title) || "",
    kit,
    // The Site Settings as last saved; kitDirty is "kit differs from this".
    kitSaved: kit,
    // Where the last Site Settings save sits in the undo timeline (History shows it).
    kitCheckpoint: null,
    pageSettings:
      config.pageSettings && !Array.isArray(config.pageSettings) ? config.pageSettings : {},
    kitDirty: false,
    past: [],
    future: [],
    lastKey: null,
    lastTime: 0,
    toast: null,
    navigator: false,
    presets: config.presets && !Array.isArray(config.presets) ? config.presets : {},
    globalClasses:
      config.globalClasses && !Array.isArray(config.globalClasses) ? config.globalClasses : {},
    renderTick: 0,
  };
}

/**
 * One undo step for a change to the element tree (history.js keeps the
 * Page Settings and Site Settings in every step too).
 */
function withHistory(state, elements, key, label) {
  return record(state, { elements }, key, label);
}

/** Jump anywhere in the undo timeline. */
function jumpTo(state, k) {
  return historyJump(state, k);
}

export function reducer(state, action) {
  switch (action.type) {
    case "SET_ELEMENTS":
      return withHistory(state, syncNested(action.elements), action.key, action.label);

    case "JUMP":
      return jumpTo(state, action.index);

    case "UPDATE_SETTINGS": {
      const ids = Array.isArray(action.ids) && action.ids.length ? action.ids : [action.id];
      let elements = state.elements;
      ids.forEach((one) => {
        elements = tree.update(elements, one, (el) => {
          const settings = { ...(el.settings || {}) };
          Object.keys(action.patch).forEach((k) => {
            const v = action.patch[k];
            if (undefined === v) {
              delete settings[k];
            } else {
              settings[k] = v;
            }
          });
          return { ...el, settings };
        });
      });
      // Items added, removed or reordered, or the layout mode switched: the item Boxes follow.
      elements = syncNested(elements);
      // Oculus: what was just added is listed in the page's sources (S-2750); a header has none.
      const post = config.post || {};
      elements = withSources(state.elements, elements, post.templateType ? undefined : post.sources);
      const changed = tree.find(state.elements, action.id);
      return withHistory(
        state,
        elements,
        action.key || "set:" + action.id + ":" + Object.keys(action.patch).join(","),
        "Edited " + (changed ? titleOf(changed.el) : "element"),
      );
    }

    case "MULTI_TOGGLE": {
      if (!action.id) {
        return state;
      }
      const base = state.multi.length ? state.multi : state.selectedId ? [state.selectedId] : [];
      const multi = base.includes(action.id)
        ? base.filter((x) => x !== action.id)
        : [...base, action.id];
      const selectedId = multi.length ? multi[multi.length - 1] : null;
      return {
        ...state,
        multi: multi.length > 1 ? multi : [],
        selectedId,
        panel: selectedId ? ("notes" === state.panel ? "notes" : "element") : state.panel,
      };
    }

    case "SELECT":
      if (
        action.id === state.selectedId &&
        !action.tab &&
        !state.multi.length &&
        (!action.id || "element" === state.panel)
      ) {
        return state;
      }
      return {
        ...state,
        multi: [],
        selectedId: action.id,
        // In the Notes panel a click picks the element to comment on instead of editing it.
        panel: action.id
          ? "notes" === state.panel
            ? "notes"
            : "element"
          : "element" === state.panel
            ? "widgets"
            : state.panel,
        tab: action.tab || (action.id !== state.selectedId ? "content" : state.tab),
      };

    case "HOVER":
      return action.id === state.hoverId ? state : { ...state, hoverId: action.id };

    case "SET_TAB":
      return { ...state, tab: action.tab };

    case "SET_PANEL":
      // The selection is kept so a widget clicked in the panel goes into the selected column.
      return { ...state, panel: action.panel };

    case "TOGGLE_NAVIGATOR":
      return { ...state, navigator: !state.navigator };

    case "SET_DEVICE":
      return { ...state, device: action.device };

    case "UNDO":
      return jumpTo(state, state.past.length - 1);

    case "REDO":
      return jumpTo(state, state.past.length + 1);

    case "SET_PAGE_SETTINGS": {
      const pageSettings = { ...state.pageSettings };
      Object.keys(action.patch).forEach((k) => {
        if (undefined === action.patch[k]) {
          delete pageSettings[k];
        } else {
          pageSettings[k] = action.patch[k];
        }
      });
      return record(
        state,
        { pageSettings },
        action.key || "page:" + Object.keys(action.patch).join(","),
        action.label || "Changed page settings",
      );
    }

    case "REPLACE_PAGE_SETTINGS":
      // Restoring a revision: joins the "Restored a revision" step made just before it.
      return record(
        state,
        { pageSettings: action.settings || {} },
        action.key || "restore-revision",
        action.label || "Restored a revision",
      );

    case "SET_PRESETS":
      config.presets = action.presets || {};
      return { ...state, presets: config.presets, renderTick: state.renderTick + 1 };

    case "SET_GLOBAL_CLASSES": {
      // Rebuild the class picker options shown on every element.
      const options = {};
      Object.values(action.classes || {}).forEach((c) => (options[c.id] = c.name));
      Object.values(config.widgets || {}).forEach((w) =>
        (w.controls || []).forEach((c) => {
          if ("_global_classes" === c.name) {
            c.options = options;
          }
        }),
      );
      return { ...state, globalClasses: action.classes || {}, renderTick: state.renderTick + 1 };
    }

    case "FORCE_RENDER":
      return { ...state, renderTick: state.renderTick + 1 };

    case "SET_TITLE":
      return { ...state, title: action.title, dirty: true };

    case "LOAD_DOC":
      // A header or footer opened in place: its own layout, with a fresh undo history.
      return {
        ...state,
        elements: syncNested(action.elements || []),
        pageSettings: action.pageSettings,
        title: action.title,
        status: action.status,
        dirty: false,
        saving: false,
        past: [],
        future: [],
        kitCheckpoint: null,
        selectedId: null,
        multi: [],
        hoverId: null,
        lastKey: null,
        lastTime: 0,
        panel: "widgets",
      };

    case "RESTORE":
      // Back to the page exactly as it was left, unsaved changes included.
      // Site Settings are site-wide: the page's undo steps take the current ones.
      return {
        ...rebaseKit(action.state, state.kit),
        saving: false,
        kitSaved: state.kitSaved,
        kitDirty: state.kit !== state.kitSaved,
        kitCheckpoint: null,
        presets: state.presets,
        globalClasses: state.globalClasses,
        toast: state.toast,
        renderTick: state.renderTick + 1,
      };

    case "SAVE_START":
      return { ...state, saving: true };

    case "SAVE_DONE": {
      // Edits made while the request was in flight are still unsaved: only a
      // save of exactly what is on screen now clears the dirty flag.
      const sent = action.sent;
      const same =
        !sent ||
        (sent.elements === state.elements &&
          sent.title === state.title &&
          sent.pageSettings === state.pageSettings);
      return {
        ...state,
        saving: false,
        dirty: same ? false : state.dirty,
        status: action.status || state.status,
      };
    }

    case "SAVE_FAIL":
      return { ...state, saving: false };

    case "SET_KIT":
      // A save is a checkpoint (history.js); edits before it are undoable steps.
      if (action.saved) {
        return kitCheckpoint(state, action.kit);
      }
      return record(
        state,
        { kit: action.kit },
        action.key || "kit",
        action.label || "Changed site settings",
      );

    case "TOAST":
      return { ...state, toast: action.toast };

    default:
      return state;
  }
}

/* Element config helpers ------------------------------------------- */

export function typeOf(el) {
  if (!el) {
    return null;
  }
  if ("section" === el.elType) {
    return config.widgets[el.isInner ? "inner-section" : "section"];
  }
  if ("column" === el.elType) {
    return config.widgets.column;
  }
  if ("container" === el.elType) {
    return config.widgets.container;
  }
  return config.widgets[el.widgetType] || null;
}

/** Content-only editors (Role Manager) may change text, links and images only. */
export const CONTENT_ONLY = !!(config.roleCaps && "content" === config.roleCaps.access);
export const CONTENT_TYPES = ["text", "textarea", "wysiwyg", "url", "media", "gallery", "repeater"];

/** True when the element or one of its ancestors is locked. */
export function isLocked(elements, id) {
  const r = id ? tree.find(elements, id) : null;
  if (!r) {
    return false;
  }
  if (r.el.settings && "yes" === r.el.settings._locked) {
    return true;
  }
  return (r.path || []).some((p) => p && p.settings && "yes" === p.settings._locked);
}

export function titleOf(el) {
  const t = typeOf(el);
  return t ? t.title : (el && el.widgetType) || "Element";
}

export function presetFor(el) {
  const t = typeOf(el);
  const id = el && el.settings && el.settings._preset;
  const p = id && config.presets ? config.presets[id] : null;
  return p && t && p.type === t.name ? p : null;
}

export function settingsWithDefaults(el) {
  const t = typeOf(el);
  const p = presetFor(el);
  return {
    ...((t && t.defaults) || {}),
    ...((p && p.settings) || {}),
    ...((el && el.settings) || {}),
  };
}
