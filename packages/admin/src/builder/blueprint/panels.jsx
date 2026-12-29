/**
 * Left panel: widget list, element settings, site settings, page settings.
 */
import { wp } from "./wp";
import {
  CONTENT_ONLY,
  CONTENT_TYPES,
  isLocked,
  config,
  useStore,
  typeOf,
  titleOf,
  settingsWithDefaults,
  presetFor,
} from "./store";
import { Field, conditionMet, ColorControl, SectionControls, STATE_LABELS } from "./controls";
import { KeepAs } from "./keep-as";
import { refreshHoverPreview, setHoverPreview } from "./force-state";
import { Icon, PanelSection, Button } from "./ui";
import * as tree from "./tree";

/** Whether a stored setting is this control's, on any device ("title_color" is not "title"'s). */
export const isOf = (c, key) =>
  key === c.name || (config.devices || []).some((d) => key === c.name + "_" + d);

/**
 * Whether a control shows in the panel. "ui_condition" only hides a control
 * (the value still applies to the page), and a control that already has a value
 * on this element stays visible so nothing set earlier becomes hard to find.
 */
function shown(c, settings, el) {
  if (!conditionMet(c.condition, settings)) {
    return false;
  }
  if (!c.ui_condition || conditionMet(c.ui_condition, settings)) {
    return true;
  }
  const own = (el && el.settings) || {};
  return Object.keys(own).some(
    (k) =>
      isOf(c, k) &&
      "" !== own[k] &&
      null !== own[k] &&
      !(own[k] && "object" === typeof own[k] && "" === (own[k].size ?? "")),
  );
}

const { useState, useMemo, useEffect } = wp.element;
const { __, sprintf } = wp.i18n;

/* ------------------------------------------------------------------ */
/* Widgets                                                            */
/* ------------------------------------------------------------------ */

const RECENT_WIDGETS_KEY = "bpb_recent_widgets_" + ((config.user && config.user.id) || 0);
const RECENT_WIDGETS_MAX = 8;

function readRecentWidgets() {
  try {
    const v = JSON.parse(window.localStorage.getItem(RECENT_WIDGETS_KEY) || "[]");
    return Array.isArray(v)
      ? v.filter((x) => "string" === typeof x).slice(0, RECENT_WIDGETS_MAX)
      : [];
  } catch (e) {
    return [];
  }
}

/** Remember a widget that was just added (most recent first, last 8, per user in this browser). */
export function noteRecentWidget(name) {
  if (!name) {
    return;
  }
  const next = [name, ...readRecentWidgets().filter((n) => n !== name)].slice(
    0,
    RECENT_WIDGETS_MAX,
  );
  try {
    window.localStorage.setItem(RECENT_WIDGETS_KEY, JSON.stringify(next));
  } catch (e) {}
  window.dispatchEvent(new window.CustomEvent("bpb-recent-widgets"));
}

export function WidgetsPanel({ onAdd }) {
  const [q, setQ] = useState("");
  const [recent, setRecent] = useState(readRecentWidgets);
  useEffect(() => {
    const h = () => setRecent(readRecentWidgets());
    window.addEventListener("bpb-recent-widgets", h);
    return () => window.removeEventListener("bpb-recent-widgets", h);
  }, []);
  const [favs, setFavs] = useState(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem("bpb_fav_widgets") || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  });
  if (CONTENT_ONLY) {
    return (
      <p className="bpb-empty-note">
        {__(
          "You can edit the words, links and images on this page. Click any text or image to change it. Layout and design are locked for your account.",
          "blueprint-builder",
        )}
      </p>
    );
  }
  const cats = config.categories || [];
  // A top-level section isn't a registered element: this tile adds one with a single column; drop it between sections or click it to add at the end.
  const sectionTile = {
    name: "section",
    title: __("Section", "blueprint-builder"),
    icon: "columns",
    keywords: ["row", "columns", "layout", "structure", "grid"],
    categories: ["layout"],
    show: true,
  };
  const widgets = [
    sectionTile,
    ...Object.values(config.widgets || {}).filter(
      (w) =>
        w.show &&
        fitsHere(w) &&
        ("widget" === w.type || "inner-section" === w.name || "container" === w.name),
    ),
  ];
  const query = q.trim().toLowerCase();
  const match = (w) =>
    !query ||
    w.title.toLowerCase().includes(query) ||
    w.name.includes(query) ||
    (w.keywords || []).some((k) => k.toLowerCase().includes(query));
  const list = widgets.filter(match);
  const toggleFav = (name) => {
    const next = favs.includes(name) ? favs.filter((f) => f !== name) : [...favs, name];
    setFavs(next);
    try {
      window.localStorage.setItem("bpb_fav_widgets", JSON.stringify(next));
    } catch (e) {}
  };
  const tile = (w, keyPrefix = "") => (
    <div key={keyPrefix + w.name} className="bpb-tile-wrap">
      <button
        type="button"
        className="bpb-tile"
        draggable
        onDragStart={(e) => {
          window.BPB_DRAG = { kind: "new", type: w.name };
          e.dataTransfer.setData("text/plain", "bpb:" + w.name);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onDragEnd={() => {
          window.BPB_DRAG = null;
        }}
        onClick={() => onAdd(w.name)}
      >
        <Icon name={w.icon} size={24} />
        <span>{w.title}</span>
      </button>
      <button
        type="button"
        className={"bpb-tile__fav" + (favs.includes(w.name) ? " is-on" : "")}
        aria-pressed={favs.includes(w.name)}
        aria-label={
          (favs.includes(w.name)
            ? __("Remove from favorites:", "blueprint-builder")
            : __("Add to favorites:", "blueprint-builder")) +
          " " +
          w.title
        }
        onClick={() => toggleFav(w.name)}
      >
        ★
      </button>
    </div>
  );
  return (
    <div className="bpb-widgets">
      <div className="bpb-widgets__search">
        <label className="screen-reader-text" htmlFor="bpb-widget-search">
          {__("Search widgets", "blueprint-builder")}
        </label>
        <input
          id="bpb-widget-search"
          type="search"
          className="bpb-input"
          placeholder={__("Search widgets…", "blueprint-builder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <p className="bpb-widgets__hint">
        {__(
          "Drag a widget into the page, or click to add it to the selected column. Star the ones you use most.",
          "blueprint-builder",
        )}
      </p>
      {recent.length > 0 && !query && widgets.some((w) => recent.includes(w.name)) && (
        <section className="bpb-widgets__cat bpb-widgets__recent">
          <h2 className="bpb-widgets__cat-title">{__("Recently used", "blueprint-builder")}</h2>
          <div className="bpb-widgets__grid">
            {recent
              .map((n) => widgets.find((w) => w.name === n))
              .filter(Boolean)
              .map((w) => tile(w, "recent-"))}
          </div>
        </section>
      )}
      {!query && widgets.some((w) => favs.includes(w.name)) && (
        <section className="bpb-widgets__cat">
          <h2 className="bpb-widgets__cat-title">{__("Favorites", "blueprint-builder")}</h2>
          <div className="bpb-widgets__grid">
            {widgets.filter((w) => favs.includes(w.name)).map((w) => tile(w, "fav-"))}
          </div>
        </section>
      )}
      {cats.map((cat) => {
        const items = list.filter(
          (w) =>
            (w.categories || [])[0] === cat.id ||
            (!cats.some((c) => c.id === (w.categories || [])[0]) && "general" === cat.id),
        );
        if (!items.length) {
          return null;
        }
        return (
          <section key={cat.id} className="bpb-widgets__cat">
            <h2 className="bpb-widgets__cat-title">{cat.title}</h2>
            <div className="bpb-widgets__grid">{items.map((w) => tile(w))}</div>
          </section>
        );
      })}
      {!list.length && (
        <p className="bpb-empty-note">{__("No widgets match your search.", "blueprint-builder")}</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Style presets                                                      */
/* ------------------------------------------------------------------ */

function styleKeys(type) {
  const keys = [];
  type.controls.forEach((c) => {
    if ("style" === c.tab && "_preset" !== c.name) {
      keys.push(c.name, c.name + "_tablet", c.name + "_mobile");
    }
  });
  return keys;
}

/** Whether a widget goes where we are: a page, or a header or footer (Oculus). */
export const fitsHere = (w) => !w.on || w.on[(config.post || {}).templateType || "page"];

function PresetBar({ el, type }) {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const list = Object.values(state.presets || {}).filter((p) => p.type === type.name);
  const current = presetFor(el);
  const own = el.settings || {};
  const keys = styleKeys(type);
  const ownStyle = {};
  keys.forEach((k) => undefined !== own[k] && (ownStyle[k] = own[k]));
  const overrides = Object.keys(ownStyle).length;
  const apiFetch = wp.apiFetch;
  const setLink = (id) =>
    dispatch({ type: "UPDATE_SETTINGS", id: el.id, patch: { _preset: id || undefined } });
  const save = (data, after) => {
    setBusy(true);
    apiFetch({ path: "/bpb/v1/presets", method: "POST", data })
      .then((res) => {
        setBusy(false);
        dispatch({ type: "SET_PRESETS", presets: res.presets });
        after && after(res);
      })
      .catch(() => setBusy(false));
  };
  const clearOwnStyle = () => {
    const patch = {};
    Object.keys(ownStyle).forEach((k) => (patch[k] = undefined));
    return patch;
  };
  return (
    <div className="bpb-preset-bar">
      <div className="bpb-field bpb-field--inline">
        <div className="bpb-field__label">
          <label htmlFor="bpb-preset">{__("Style preset", "blueprint-builder")}</label>
        </div>
        <div className="bpb-field__control">
          <select
            id="bpb-preset"
            className="bpb-input bpb-select"
            value={current ? current.id : ""}
            onChange={(e) => setLink(e.target.value)}
          >
            <option value="">{__("None", "blueprint-builder")}</option>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="bpb-preset-bar__actions">
        {!naming && (
          <button
            type="button"
            className="bpb-link-btn"
            disabled={busy}
            onClick={() => setNaming(true)}
          >
            {__("Save style as new preset", "blueprint-builder")}
          </button>
        )}
        {naming && (
          <form
            className="bpb-preset-bar__name"
            onSubmit={(e) => {
              e.preventDefault();
              save(
                {
                  name,
                  type: type.name,
                  settings: { ...((current && current.settings) || {}), ...ownStyle },
                },
                (res) => {
                  setNaming(false);
                  setName("");
                  dispatch({
                    type: "UPDATE_SETTINGS",
                    id: el.id,
                    patch: { ...clearOwnStyle(), _preset: res.id },
                  });
                },
              );
            }}
          >
            {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
            <input
              className="bpb-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={__("Preset name", "blueprint-builder")}
              aria-label={__("Preset name", "blueprint-builder")}
              autoFocus
              required
            />
            <button type="submit" className="bpb-btn bpb-btn--primary bpb-btn--sm" disabled={busy}>
              {__("Save", "blueprint-builder")}
            </button>
            <button
              type="button"
              className="bpb-btn bpb-btn--ghost bpb-btn--sm"
              onClick={() => setNaming(false)}
            >
              {__("Cancel", "blueprint-builder")}
            </button>
          </form>
        )}
        {current && overrides > 0 && (
          <button
            type="button"
            className="bpb-link-btn"
            disabled={busy}
            onClick={() =>
              save(
                { id: current.id, type: type.name, settings: { ...current.settings, ...ownStyle } },
                () => dispatch({ type: "UPDATE_SETTINGS", id: el.id, patch: clearOwnStyle() }),
              )
            }
          >
            {/* translators: %d: number of changed settings */}
            {sprintf(__("Update preset with %d change(s)", "blueprint-builder"), overrides)}
          </button>
        )}
        {current && (
          <button
            type="button"
            className="bpb-link-btn"
            onClick={() =>
              dispatch({
                type: "UPDATE_SETTINGS",
                id: el.id,
                patch: { ...current.settings, ...ownStyle, _preset: undefined },
              })
            }
          >
            {__("Detach (keep the look, unlink)", "blueprint-builder")}
          </button>
        )}
      </div>
      {current && (
        <p className="bpb-field__help">
          {__(
            "Changes you make below apply to this element only, until you update the preset.",
            "blueprint-builder",
          )}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Element settings                                                   */
/* ------------------------------------------------------------------ */

export function ElementPanel({ plain = false } = {}) {
  const { state, dispatch } = useStore();
  const [q, setQ] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  // "Preview hover" follows the selection, and stops when the element panel closes.
  useEffect(() => refreshHoverPreview(state.selectedId), [state.selectedId, state.renderTick]);
  useEffect(() => () => setHoverPreview(false), []);
  const found = tree.find(state.elements, state.selectedId);
  if (!found) {
    return (
      <p className="bpb-empty-note">{__("Select an element to edit it.", "blueprint-builder")}</p>
    );
  }
  const el = found.el;
  const type = typeOf(el);
  if (!type) {
    return (
      <p className="bpb-empty-note">{__("This widget is not available.", "blueprint-builder")}</p>
    );
  }
  const settings = settingsWithDefaults(el);
  const multiEls =
    state.multi.length > 1
      ? state.multi
          .map((x) => tree.find(state.elements, x))
          .filter(Boolean)
          .map((r) => r.el)
      : [];
  const sameTypeMulti =
    multiEls.length > 1 &&
    multiEls.every((m) => m.elType === el.elType && m.widgetType === el.widgetType);
  const isLayout = "section" === el.elType || "column" === el.elType || "container" === el.elType;
  const locked = isLocked(state.elements, el.id);
  const restricted = CONTENT_ONLY || (locked && !config.canEditKit);
  const tabs = restricted
    ? [["content", __("Content", "blueprint-builder")]]
    : [
        [
          "content",
          isLayout ? __("Layout", "blueprint-builder") : __("Content", "blueprint-builder"),
        ],
        ["style", __("Style", "blueprint-builder")],
        ["advanced", __("Advanced", "blueprint-builder")],
      ];
  const tab = restricted || plain ? "content" : state.tab;
  const allowed = (c) => !restricted || CONTENT_TYPES.includes(c.type);
  const sections = type.sections.filter(
    (s) => s.tab === tab && conditionMet(s.condition, settings),
  );
  const setDevice = (d) => dispatch({ type: "SET_DEVICE", device: d });
  const onChange = (patch) => {
    if (patch.__structure) {
      dispatch({
        type: "SET_ELEMENTS",
        elements: tree.update(state.elements, el.id, () => patch.__structure),
        label: __("Changed structure", "blueprint-builder"),
      });
      return;
    }
    // Several elements of the same type selected: change them all.
    dispatch({
      type: "UPDATE_SETTINGS",
      id: el.id,
      ids: sameTypeMulti ? state.multi : null,
      patch,
    });
  };
  return (
    <div className="bpb-element-panel">
      <div className="bpb-panel-tabs" role="tablist" hidden={plain}>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "is-active" : ""}
            onClick={() => dispatch({ type: "SET_TAB", tab: id })}
          >
            {label}
          </button>
        ))}
      </div>
      {multiEls.length > 1 && (
        <div className="bpb-multi-note" role="status">
          {sameTypeMulti
            ? /* translators: 1: count, 2: element type */
              sprintf(
                __("Editing %1$d × %2$s. Changes apply to all of them.", "blueprint-builder"),
                multiEls.length,
                titleOf(el),
              )
            : /* translators: %d: count */
              sprintf(
                __(
                  "%d elements selected (different types). Settings here change only this one; right-click for actions on all.",
                  "blueprint-builder",
                ),
                multiEls.length,
              )}
        </div>
      )}
      {locked && (
        <div className="bpb-lock-note" role="note">
          <span aria-hidden="true">🔒</span>
          {config.canEditKit
            ? __(
                "Locked: it can't be moved or deleted. You can still change it as an admin.",
                "blueprint-builder",
              )
            : __(
                "Locked by an admin: you can change its text and images only.",
                "blueprint-builder",
              )}
        </div>
      )}
      {!locked && (
        <KeepAs el={el} state={state} dispatch={dispatch} several={multiEls.length > 1} />
      )}
      <div className="bpb-settings-search" hidden={plain}>
        <label className="screen-reader-text" htmlFor="bpb-settings-q">
          {__("Search settings", "blueprint-builder")}
        </label>
        <input
          id="bpb-settings-q"
          type="search"
          className="bpb-input"
          placeholder={__("Search settings…", "blueprint-builder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="button"
          className={"bpb-chip" + (changedOnly ? " is-on" : "")}
          aria-pressed={changedOnly}
          onClick={() => setChangedOnly(!changedOnly)}
          title={__("Show only settings changed on this element", "blueprint-builder")}
        >
          {__("Changed", "blueprint-builder")}
        </button>
      </div>
      {(q.trim() || changedOnly) && !plain ? (
        <div className="bpb-element-panel__body" key={el.id + "search"}>
          {(() => {
            const query = q.trim().toLowerCase();
            const own = el.settings || {};
            const isChanged = (c) =>
              Object.keys(own).some((k) => isOf(c, k));
            const tabLabel = {
              content: __("Content", "blueprint-builder"),
              style: __("Style", "blueprint-builder"),
              advanced: __("Advanced", "blueprint-builder"),
            };
            const hits = type.sections
              .map((sec) => ({
                sec,
                controls: type.controls.filter(
                  (c) =>
                    c.section === sec.id &&
                    allowed(c) &&
                    !["hidden", "heading", "notice"].includes(c.type) &&
                    shown(c, settings, el) &&
                    (!query ||
                      String(c.label || "")
                        .toLowerCase()
                        .includes(query) ||
                      String(sec.label || "")
                        .toLowerCase()
                        .includes(query)) &&
                    (!changedOnly || isChanged(c)),
                ),
              }))
              .filter((h) => h.controls.length && (!restricted || "content" === h.sec.tab));
            if (!hits.length) {
              return (
                <p className="bpb-empty-note">
                  {changedOnly && !query
                    ? __("Nothing has been changed on this element yet.", "blueprint-builder")
                    : __("No settings match.", "blueprint-builder")}
                </p>
              );
            }
            return hits.map((h) => (
              <PanelSection
                key={h.sec.id}
                title={(tabLabel[h.sec.tab] || "") + " › " + h.sec.label}
                initialOpen
              >
                {h.controls.map((c) => (
                  <Field
                    key={c.name}
                    control={
                      c.state && STATE_LABELS[c.state]
                        ? {
                            ...c,
                            label: c.label + " (" + STATE_LABELS[c.state].toLowerCase() + ")",
                          }
                        : c
                    }
                    settings={settings}
                    onChange={onChange}
                    device={state.device}
                    setDevice={setDevice}
                    el={el}
                  />
                ))}
              </PanelSection>
            ));
          })()}
        </div>
      ) : (
        <div className="bpb-element-panel__body" key={el.id + tab}>
          {"style" === tab && config.presets && <PresetBar el={el} type={type} />}
          {sections.map((sec, i) => {
            const controls = type.controls.filter(
              (c) => c.section === sec.id && allowed(c) && shown(c, settings, el),
            );
            if (!controls.length) {
              return null;
            }
            return (
              <PanelSection key={sec.id} title={sec.label} initialOpen={0 === i}>
                <SectionControls
                  controls={controls}
                  sectionId={sec.id}
                  elId={el.id}
                  renderField={(c) => (
                    <Field
                      key={c.name}
                      control={c}
                      settings={settings}
                      onChange={onChange}
                      device={state.device}
                      setDevice={setDevice}
                      el={el}
                    />
                  )}
                />
              </PanelSection>
            );
          })}
          {!sections.length && (
            <p className="bpb-empty-note">{__("Nothing to set here.", "blueprint-builder")}</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Navigator                                                          */
/* ------------------------------------------------------------------ */

// The Structure panel lives in navigator.jsx.
export { Navigator } from "./navigator";

/* ------------------------------------------------------------------ */
/* Site settings (kit)                                                */
/* ------------------------------------------------------------------ */

export function SiteSettingsPanel({ onSave, onStylebook, stylebook }) {
  const { state, dispatch } = useStore();
  const kit = state.kit;
  // Each change is an undo step (quick changes to the same setting join one step). The canvas updates at once.
  const set = (patch, key, label) => {
    const next = { ...kit, ...patch };
    config.kitLive = next;
    dispatch({
      type: "SET_KIT",
      kit: next,
      key: "kit:" + (key || Object.keys(patch).join(",")),
      label: label || __("Changed site settings", "blueprint-builder"),
    });
  };
  const fonts = config.fonts || { system: [], google: [] };
  const allFonts = ["", ...fonts.system, ...fonts.google];
  const setColor = (listKey, i, patch) => {
    const list = (kit[listKey] || []).slice();
    list[i] = { ...list[i], ...patch };
    /* translators: %s: color name */
    set(
      { [listKey]: list },
      listKey + ":" + i + ":" + Object.keys(patch).join(","),
      sprintf(__("Changed global color %s", "blueprint-builder"), list[i].title || ""),
    );
  };
  const setFont = (i, patch) => {
    const list = (kit.fonts || []).slice();
    list[i] = { ...list[i], ...patch };
    /* translators: %s: font name */
    set(
      { fonts: list },
      "fonts:" + i + ":" + Object.keys(patch).join(","),
      sprintf(__("Changed global font %s", "blueprint-builder"), list[i].title || ""),
    );
  };
  const fontRefs = { "": __("Theme default", "blueprint-builder") };
  (kit.fonts || []).forEach((f) => (fontRefs[f._id] = f.title));
  if (!config.canEditKit) {
    return (
      <p className="bpb-empty-note">
        {__("Only administrators can change Site Settings.", "blueprint-builder")}
      </p>
    );
  }
  const num = (key, label, help) => (
    <div className="bpb-field bpb-field--inline">
      <div className="bpb-field__label">
        <label htmlFor={"kit-" + key}>{label}</label>
      </div>
      <div className="bpb-field__control">
        <input
          id={"kit-" + key}
          type="number"
          className="bpb-input bpb-input--num"
          value={kit[key] ?? ""}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      </div>
      {help && <p className="bpb-field__help">{help}</p>}
    </div>
  );
  const color = (key, label) => (
    <div className="bpb-field bpb-field--inline">
      <div className="bpb-field__label">
        <label>{label}</label>
      </div>
      <div className="bpb-field__control">
        <ColorControl value={kit[key]} onChange={(v) => set({ [key]: v || "" })} />
      </div>
    </div>
  );
  const sel = (key, label, options) => (
    <div className="bpb-field bpb-field--inline">
      <div className="bpb-field__label">
        <label htmlFor={"kit-" + key}>{label}</label>
      </div>
      <div className="bpb-field__control">
        <select
          id={"kit-" + key}
          className="bpb-input bpb-select"
          value={kit[key] || ""}
          onChange={(e) => set({ [key]: e.target.value })}
        >
          {Object.keys(options).map((k) => (
            <option key={k} value={k}>
              {options[k]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
  return (
    <div className="bpb-site-settings">
      {onStylebook && (
        <div className="bpb-site-settings__book">
          <Button
            variant={stylebook ? "primary" : "secondary"}
            className="bpb-btn--sm"
            onClick={onStylebook}
          >
            {stylebook
              ? __("Back to the page", "blueprint-builder")
              : __("Open the style book", "blueprint-builder")}
          </Button>
          <p className="bpb-field__help">
            {__(
              "See all colors, type, buttons, presets and classes on one page while you edit.",
              "blueprint-builder",
            )}
          </p>
        </div>
      )}
      <PanelSection title={__("Global colors", "blueprint-builder")} initialOpen>
        {(kit.colors || []).map((c, i) => (
          <div className="bpb-kit-row" key={c._id}>
            <ColorControl
              value={c.color}
              onChange={(v) => setColor("colors", i, { color: v || "" })}
            />
            <input
              className="bpb-input"
              value={c.title}
              onChange={(e) => setColor("colors", i, { title: e.target.value })}
              aria-label={__("Color name", "blueprint-builder")}
            />
          </div>
        ))}
        <div className="bpb-field-heading">{__("Custom colors", "blueprint-builder")}</div>
        {(kit.custom_colors || []).map((c, i) => (
          <div className="bpb-kit-row" key={c._id}>
            <ColorControl
              value={c.color}
              onChange={(v) => setColor("custom_colors", i, { color: v || "" })}
            />
            <input
              className="bpb-input"
              value={c.title}
              onChange={(e) => setColor("custom_colors", i, { title: e.target.value })}
              aria-label={__("Color name", "blueprint-builder")}
            />
            <button
              type="button"
              className="bpb-icon-btn bpb-icon-btn--danger"
              aria-label={__("Remove color", "blueprint-builder")}
              onClick={() => set({ custom_colors: kit.custom_colors.filter((_, j) => j !== i) })}
            >
              <Icon name="trash" size={13} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="bpb-btn bpb-btn--secondary bpb-btn--sm"
          onClick={() =>
            set({
              custom_colors: [
                ...(kit.custom_colors || []),
                {
                  _id: "c" + tree.uid(),
                  title: __("New color", "blueprint-builder"),
                  color: "#888888",
                },
              ],
            })
          }
        >
          + {__("Add color", "blueprint-builder")}
        </button>
      </PanelSection>
      <PanelSection title={__("Global fonts", "blueprint-builder")}>
        {(kit.fonts || []).map((f, i) => (
          <div className="bpb-kit-font" key={f._id}>
            <div className="bpb-field__label">
              <label>{f.title}</label>
            </div>
            <select
              className="bpb-input bpb-select"
              value={f.family || ""}
              onChange={(e) => setFont(i, { family: e.target.value })}
              aria-label={f.title + " " + __("family", "blueprint-builder")}
            >
              {allFonts.map((fam) => (
                <option key={fam} value={fam}>
                  {fam || __("Theme default", "blueprint-builder")}
                </option>
              ))}
            </select>
            <select
              className="bpb-input bpb-select"
              value={f.weight || "400"}
              onChange={(e) => setFont(i, { weight: e.target.value })}
              aria-label={f.title + " " + __("weight", "blueprint-builder")}
            >
              {["300", "400", "500", "600", "700", "800", "900"].map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
        ))}
      </PanelSection>
      <PanelSection title={__("Theme style", "blueprint-builder")}>
        {color("body_color", __("Body text color", "blueprint-builder"))}
        {sel("body_font", __("Body font", "blueprint-builder"), fontRefs)}
        {color("heading_color", __("Heading color", "blueprint-builder"))}
        {sel("heading_font", __("Heading font", "blueprint-builder"), fontRefs)}
        {color("link_color", __("Link color", "blueprint-builder"))}
        {color("link_hover_color", __("Link hover color", "blueprint-builder"))}
        {color("button_bg", __("Button background", "blueprint-builder"))}
        {color("button_color", __("Button text", "blueprint-builder"))}
      </PanelSection>
      <PanelSection title={__("Layout", "blueprint-builder")}>
        {num(
          "content_width",
          __("Content width (px)", "blueprint-builder"),
          __("Width of boxed sections.", "blueprint-builder"),
        )}
        {num("widgets_space", __("Space between widgets (px)", "blueprint-builder"))}
      </PanelSection>
      <div className="bpb-site-settings__save">
        <Button variant="primary" onClick={onSave} disabled={!state.kitDirty}>
          {__("Save site settings", "blueprint-builder")}
        </Button>
        <p className="bpb-field__help">
          {state.kitDirty
            ? __(
                "The canvas shows your changes; the rest of the site gets them when you save. Undo steps back through them.",
                "blueprint-builder",
              )
            : __("These apply to every page on the site.", "blueprint-builder")}
          {" " + __("Saving them is separate from saving the page.", "blueprint-builder")}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page settings                                                      */
/* ------------------------------------------------------------------ */

export function PagePanel() {
  const { state, dispatch } = useStore();
  const p = config.post || {};
  const isPopup = "popup" === p.templateType;
  const type = config.widgets[isPopup ? "popup-settings" : "page-settings"];
  const settings = { ...((type && type.defaults) || {}), ...state.pageSettings };
  const setDevice = (d) => dispatch({ type: "SET_DEVICE", device: d });
  const onChange = (patch) => dispatch({ type: "SET_PAGE_SETTINGS", patch });
  const isTemplate = "bpb_template" === p.type;
  return (
    <div className="bpb-page-panel">
      <div className="bpb-page-panel__top">
        <div className="bpb-field">
          <div className="bpb-field__label">
            <label htmlFor="bpb-page-title">{__("Title", "blueprint-builder")}</label>
          </div>
          <input
            id="bpb-page-title"
            className="bpb-input"
            value={state.title}
            onChange={(e) => dispatch({ type: "SET_TITLE", title: e.target.value })}
          />
        </div>
        <p className="bpb-field__help">
          {__("Status:", "blueprint-builder")}{" "}
          <strong>
            {"publish" === state.status
              ? __("Published", "blueprint-builder")
              : __("Draft", "blueprint-builder")}
          </strong>
        </p>
      </div>
      {type &&
        type.sections
          .filter(
            (sec) =>
              !(isTemplate && "section_page" === sec.id) &&
              !(!isTemplate && "section_template_preview" === sec.id),
          )
          .map((sec, i) => {
            const controls = type.controls.filter(
              (c) => c.section === sec.id && conditionMet(c.condition, settings),
            );
            if (!controls.length) {
              return null;
            }
            return (
              <PanelSection key={sec.id} title={sec.label} initialOpen={0 === i}>
                {controls.map((c) => (
                  <Field
                    key={c.name}
                    control={c}
                    settings={settings}
                    onChange={onChange}
                    device={state.device}
                    setDevice={setDevice}
                    el={null}
                  />
                ))}
              </PanelSection>
            );
          })}
    </div>
  );
}

export { useMemo };
